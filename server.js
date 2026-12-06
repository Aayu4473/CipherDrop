require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const pool = require('./db');
const logger = require('./logger');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    transports: ['polling', 'websocket'],
    cors: { origin: '*' },
    maxHttpBufferSize: 50*1024*1024 //upto 50MB
});

const JWT_SECRET = process.env.JWT_SECRET || 'cryptachat_enterprise_secret_key_2026';

app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Middleware: Authenticate JWT Token
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Access token required' });

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) return res.status(403).json({ error: 'Invalid or expired token' });
        req.user = user;
        next();
    });
}

// 1. REGISTER ENDPOINT
app.post('/api/register', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

    try {
        const salt = await bcrypt.genSalt(10);
        const password_hash = await bcrypt.hash(password, salt);
        
        const result = await pool.query(
            'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING user_id, username',
            [username, password_hash]
        );
        logger.info(`AUTH_REGISTER_SUCCESS: User registered with ID: ${result.rows[0].user_id} (${username})`);
        res.status(201).json({ message: 'User registered successfully', user: result.rows[0] });
    } catch (err) {
        if (err.code === '23505') {
            logger.warn(`AUTH_REGISTER_FAIL: Username "${username}" already exists`);
            return res.status(400).json({ error: 'Username already taken' });
        }
        logger.error(`AUTH_REGISTER_ERROR: ${err.message}`);
        res.status(500).json({ error: 'Database error during registration' });
    }
});

// 2. LOGIN ENDPOINT
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const userQuery = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
        if (userQuery.rows.length === 0) {
            logger.warn(`AUTH_LOGIN_FAIL: Invalid credentials for username: ${username}`);
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const user = userQuery.rows[0];
        const validPassword = await bcrypt.compare(password, user.password_hash);
        if (!validPassword) {
            logger.warn(`AUTH_LOGIN_FAIL: Incorrect password for username: ${username}`);
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const token = jwt.sign({ user_id: user.user_id, username: user.username }, JWT_SECRET, { expiresIn: '8h' });
        logger.info(`AUTH_LOGIN_SUCCESS: User ID: ${user.user_id} (${username}) logged in`);
        res.json({ token, user_id: user.user_id, username: user.username });
    } catch (err) {
        logger.error(`AUTH_LOGIN_ERROR: ${err.message}`);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// 3. PUBLIC KEY REGISTRY (Upload Public RSA Key)
app.post('/api/keys/public', authenticateToken, async (req, res) => {
    const { publicKeyText } = req.body;
    const userId = req.user.user_id;

    try {
        await pool.query(
            `INSERT INTO public_keys (user_id, public_key_text, updated_at) 
             VALUES ($1, $2, CURRENT_TIMESTAMP)
             ON CONFLICT (user_id) DO UPDATE SET public_key_text = $2, updated_at = CURRENT_TIMESTAMP`,
            [userId, publicKeyText]
        );
        logger.info(`KEY_REGISTRY_UPDATE: Public key saved for User ID: ${userId}`);
        res.json({ message: 'Public key registered successfully' });
    } catch (err) {
        logger.error(`KEY_REGISTRY_ERROR: ${err.message}`);
        res.status(500).json({ error: 'Failed to save public key' });
    }
});

// 4. FETCH USERS & PUBLIC KEYS
app.get('/api/users', authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT u.user_id, u.username, pk.public_key_text 
             FROM users u 
             LEFT JOIN public_keys pk ON u.user_id = pk.user_id 
             WHERE u.user_id != $1`,
            [req.user.user_id]
        );
        res.json(result.rows);
    } catch (err) {
        logger.error(`USER_FETCH_ERROR: ${err.message}`);
        res.status(500).json({ error: 'Failed to retrieve directory' });
    }
});

// 5. SECURE FILE RETRIEVAL ENDPOINT (IDOR-Protected BYTEA Fetch)
app.get('/api/files/:fileId', authenticateToken, async (req, res) => {
    const { fileId } = req.params;
    const requesterId = req.user.user_id;

    try {
        const result = await pool.query(
            'SELECT file_id, file_name, sender_id, receiver_id, encrypted_aes_key, iv_hex, encrypted_data FROM file_metadata WHERE file_id = $1',
            [fileId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Encrypted file not found' });
        }

        const file = result.rows[0];

        // Gate 3: Ownership-based Authorization (IDOR Protection)
        if (file.sender_id !== requesterId && file.receiver_id !== requesterId) {
            logger.warn(`IDOR_BLOCKED: Unauthorized access attempt to file_id=${fileId} by user_id=${requesterId}`);
            return res.status(403).json({ error: 'Forbidden: You are not authorized to access this payload' });
        }

        res.json({
            fileId: file.file_id,
            fileName: file.file_name,
            senderId: file.sender_id,
            encryptedAesKey: file.encrypted_aes_key,
            ivHex: file.iv_hex,
            encryptedBlobBase64: file.encrypted_data.toString('base64')
        });
    } catch (err) {
        logger.error(`FILE_RETRIEVE_ERROR: ${err.message}`);
        res.status(500).json({ error: 'Failed to retrieve encrypted file' });
    }
});

// 6. REAL-TIME SOCKET PIPELINE
io.on('connection', (socket) => {
    socket.on('join_room', (userId) => {
        socket.userId = Number(userId);
        socket.join(`user_${userId}`);
        logger.info(`SOCKET_CONNECTED: User ${userId} joined room user_${userId}`);
    });

    socket.on('send_encrypted_payload', async (data) => {
        const { senderId, receiverId, fileName, encryptedAesKey, ivHex, encryptedBlobBase64 } = data;

        try {
            const rawBuffer = Buffer.from(encryptedBlobBase64, 'base64');

            // Store encrypted binary directly in Neon PostgreSQL (BYTEA)
            const dbRes = await pool.query(
                `INSERT INTO file_metadata (file_name, sender_id, receiver_id, encrypted_aes_key, iv_hex, encrypted_data)
                 VALUES ($1, $2, $3, $4, $5, $6) RETURNING file_id, uploaded_at`,
                [fileName, senderId, receiverId, encryptedAesKey, ivHex, rawBuffer]
            );

            const fileRecord = dbRes.rows[0];
            logger.info(`FILE_TRANSFER_STORED: File ID ${fileRecord.file_id} stored in DB & dispatched to user_${receiverId}`);

            // Emit directly to the receiver's personal room
            io.to(`user_${receiverId}`).emit('receive_encrypted_payload', {
                fileId: fileRecord.file_id,
                fileName,
                senderId,
                encryptedAesKey,
                ivHex,
                encryptedBlobBase64
            });
        } catch (err) {
            logger.error(`FILE_TRANSFER_ERROR: ${err.message}`);
        }
    });

    socket.on('disconnect', () => {});
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    logger.info(`SERVER_STARTUP: CryptaChat listening on port ${PORT}`);
});