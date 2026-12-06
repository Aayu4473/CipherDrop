# CipherDrop

> End-to-end encrypted file and message dispatch for two users who need to exchange sensitive data without trusting the server. Encryption and decryption happen only in the browser, so the database stores nothing readable.

[![Live Demo](https://img.shields.io/badge/Live_Demo-Render-46E3B7?style=flat-square)](https://cipherdrop-wxk2.onrender.com)
[![Node.js](https://img.shields.io/badge/Backend-Node.js_%2B_Express-339933?style=flat-square)](server.js)
[![PostgreSQL](https://img.shields.io/badge/Database-Neon_PostgreSQL-00E599?style=flat-square)](db.js)

**Live demo:** https://cipherdrop-wxk2.onrender.com | **Source:** https://github.com/Aayu4473/CipherDrop
**Stack:** JavaScript, Node.js, Express.js, Socket.io, PostgreSQL (Neon), Web Crypto API, JWT, bcrypt, Winston. Hosted on Render.

![CipherDrop chat and encrypted file transfer between two users](docs/screenshots/chat-file-transfer.png)

---

## Try it in 30 seconds

1. Open https://cipherdrop-wxk2.onrender.com. The app runs on a free tier, so the **first load can take about a minute** while the server wakes up.
2. Test accounts: `[TODO: test username / password for user A]` and `[TODO: test username / password for user B]`. Or register your own two accounts.
3. Log in as user A in one browser window and as user B in a private window.
4. Send a file and a message from A to B, then download and open the file as B.

![Demo: send an encrypted file from one user and decrypt it as the other](docs/demo.gif)
`[TODO: record a 15-30 second GIF of steps 3-4 and save it as docs/demo.gif]`

---

## What I built and owned

- **Problem:** Typical file-sharing tools protect data only in transit (TLS). Anyone with access to the server or its database can read stored files.
- **My role:** I designed and built the whole application: client-side cryptography, REST API, database schema, real-time layer and cloud deployment. `[TODO: confirm you were the only contributor]` I built it during my IT Data Security internship at Chambal Fertilisers and Chemicals Limited (CFCL). `[TODO: confirm this wording is allowed by CFCL]`
- **Outcome:** The app is live on Render with a Neon PostgreSQL database. The database holds only ciphertext, RSA-wrapped keys and IVs (see the [database screenshot](docs/screenshots/neon-encrypted-db.png)).

---

## Key features

- **Server never holds readable files.** Files are encrypted in the browser with AES-256-GCM before upload ([`public/index.html`](public/index.html)).
- **Only the sender and recipient can download a file.** Every file request is checked against the record's `sender_id` and `receiver_id` ([`server.js`](server.js)).
- **Instant delivery.** Socket.io notifies the recipient as soon as a file or message arrives, using per-user isolated rooms ([`server.js`](server.js)).
- **Files survive restarts.** Encrypted file bytes live in a PostgreSQL `BYTEA` column, not on the host's temporary disk ([`db.js`](db.js)).
- **Traceable activity.** Winston audit logging writes timestamped events to the console and to `security_audit.log` ([`logger.js`](logger.js)).

---

## How it works

```mermaid
sequenceDiagram
    participant S as Sender browser
    participant API as Express + Socket.io (Render)
    participant DB as Neon PostgreSQL
    participant R as Recipient browser

    Note over S,R: Each browser generated an RSA-2048 key pair at registration. Public keys are stored on the server.
    S->>API: Request recipient's public key (JWT)
    API->>DB: Read public_keys
    DB-->>API: Public key
    API-->>S: Recipient's public key
    S->>S: Generate AES-256 key and random IV
    S->>S: Encrypt file with AES-256-GCM
    S->>S: Wrap AES key with recipient's RSA-OAEP public key
    S->>API: Upload ciphertext, wrapped key, IV (JWT)
    API->>API: Verify JWT
    API->>DB: Insert into file_metadata
    API-->>R: Socket.io event to recipient's room
    R->>API: Request file (JWT)
    API->>API: Check requester is sender or receiver
    API->>DB: Read record
    API-->>R: Ciphertext, wrapped key, IV
    R->>R: Unwrap AES key with private key
    R->>R: Decrypt file locally
```

Client-side crypto: [`public/index.html`](public/index.html). Server routes, JWT middleware and Socket.io: [`server.js`](server.js). `[TODO: if you move the crypto functions into public/crypto.js, update these links]`

---

## Security design

| What the server can see | What the server cannot see |
| --- | --- |
| Usernames and bcrypt password hashes | Plaintext file contents |
| RSA public keys | The unwrapped AES key |
| File names, sender and receiver IDs, upload time | Users' RSA private keys |
| Ciphertext bytes (and their size) | Plaintext of messages `[TODO: confirm messages are never stored or logged in plaintext]` |
| RSA-wrapped AES keys and IVs | |

**Algorithms and parameters**

- **Data encryption:** AES-256-GCM with a fresh random key and IV per file. IVs are 96-bit and stored as 24 hex characters in `iv_hex`.
- **Key exchange:** RSA-2048-OAEP via the Web Crypto API. Hash function: `[TODO: confirm, e.g. SHA-256]`.
- **Passwords:** hashed with bcrypt. Cost factor: `[TODO: confirm]`.
- **Sessions:** JSON Web Tokens (`jsonwebtoken`), signed with a secret held in an environment variable.
- **Private key storage:** `[TODO: where does the private key live in the browser, e.g. memory, localStorage or IndexedDB?]`
- **Public key verification:** `[TODO: does the app show or compare key fingerprints? If not, write "not implemented" here and keep the limitation below.]`

**Threat model**

| Protects against | Out of scope |
| --- | --- |
| Someone reading the database or a backup (only ciphertext is stored) | A compromised browser or an XSS flaw that exposes the private key |
| A network observer (TLS plus end-to-end encryption) | A malicious server serving altered JavaScript or substituting a public key |
| One user fetching another user's file by changing an ID (ownership check) | Hiding metadata such as file names and who sent to whom |
| Plaintext passwords leaking (bcrypt hashes only) | Forward secrecy and denial-of-service defence |

---

## Architecture and stack

```mermaid
flowchart LR
    B[Browser: UI + Web Crypto API] -- HTTPS + JWT --> A[Render: Node.js + Express]
    B <-- WebSocket --> A
    A -- pg pool, SSL --> N[(Neon PostgreSQL)]
    A --> L[Winston logs: console + file]
```

| Layer | Technology | Why I chose it |
| --- | --- | --- |
| Frontend and crypto | HTML, CSS, vanilla JavaScript, Web Crypto API | Built into browsers, so no extra crypto dependency and keys stay on the client |
| Backend | Node.js, Express.js | Simple REST API with JWT middleware |
| Real time | Socket.io | WebSocket delivery with a polling fallback and built-in rooms |
| Auth | `jsonwebtoken`, `bcrypt` | Stateless sessions and salted password hashes |
| Database | Neon PostgreSQL via `pg`, SSL required | Relational ownership data plus `BYTEA` storage, with a free tier that does not expire |
| Logging | Winston | Timestamped audit events on console and file |
| Hosting | Render web service (Singapore), deployed from GitHub `main` | Free tier with continuous deployment, in the same region as the database |

<details>
<summary>Database schema</summary>

```sql
CREATE TABLE IF NOT EXISTS users (
    user_id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public_keys (
    key_id SERIAL PRIMARY KEY,
    user_id INT UNIQUE NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    public_key_text TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS file_metadata (
    file_id SERIAL PRIMARY KEY,
    file_name VARCHAR(255) NOT NULL,
    sender_id INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    receiver_id INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    encrypted_aes_key TEXT NOT NULL,
    iv_hex VARCHAR(64) NOT NULL,
    encrypted_data BYTEA NOT NULL,
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

</details>

---

## Engineering decisions and trade-offs

**1. Hybrid encryption (AES-GCM for data, RSA-OAEP for the key)**
- **Decision:** Encrypt each file with a fresh AES key, then wrap that key with the recipient's RSA public key.
- **What I rejected:** Encrypting whole files with RSA.
- **Why:** RSA is slow and limited in input size. AES handles large binary data quickly, and GCM also detects tampering.

**2. Encrypt in the browser, not on the server**
- **Decision:** Use the Web Crypto API on the client, so the server only relays and stores ciphertext.
- **What I rejected:** Server-side encryption, where the server would hold the keys.
- **Why:** The server then never has plaintext or private keys to leak or log. The trade-off is that users must keep their private keys safe, and the code that runs in the browser has to be trusted.

**3. Store ciphertext in PostgreSQL `BYTEA`**
- **Decision:** Persist encrypted files in the database next to their metadata.
- **What I rejected:** Saving files to the server's disk.
- **Why:** Render's free filesystem is wiped on restart, which would orphan the metadata rows. The trade-off is the 1 GB free storage cap on Neon, so file size is limited. `[TODO: state your maximum upload size]`

**4. Check ownership on every file request**
- **Decision:** After JWT verification, confirm the requester's ID matches `sender_id` or `receiver_id` before returning data.
- **What I rejected:** Trusting a valid token alone.
- **Why:** A valid token proves who the user is, not whether they own the record. This prevents insecure direct object reference (IDOR) attacks.

*Edit the "rejected" lines to match what you actually considered.*

---

## API overview

`[TODO: replace with your real routes. Open server.js and list every route, its method and whether it uses the JWT middleware.]`

| Endpoint | Auth required | Purpose |
| --- | --- | --- |
| `POST /api/login` `[TODO: confirm]` | No | Log in and receive a JWT |
| `POST /api/register` `[TODO: confirm path]` | No | Create an account and publish the public key |
| `GET /api/users` `[TODO: confirm]` | Yes | List users available to message |
| `GET /api/keys/public` `[TODO: confirm path and params]` | Yes | Fetch a user's RSA public key |
| `POST /api/files` `[TODO: confirm path]` | Yes | Upload ciphertext, wrapped key and IV |
| `GET /api/files/:id` `[TODO: confirm path]` | Yes, sender or receiver only | Download ciphertext, wrapped key and IV |

Real-time events (Socket.io): `[TODO: list event names, e.g. the event emitted when a file or message arrives]`

---

## Testing and results

**Automated tests: none yet.** `test_db.js` is a manual script that checks the database connection.

**Verified manually on the live deployment**
- The Neon `file_metadata` table holds wrapped keys and IVs, not readable keys ([screenshot](docs/screenshots/neon-encrypted-db.png)). `[TODO: after moving file bytes into encrypted_data, re-take this screenshot with that column visible]`
- `[TODO: add only checks you actually did, e.g. "A file sent from user A was downloaded and opened intact by user B" and "User C was denied access to A's file".]`

**Planned**
- Jest and Supertest tests for authentication, ownership checks and the encrypt-decrypt round trip
- Tamper test: a modified ciphertext must fail to decrypt
- `npm audit` and an OWASP ZAP baseline scan, with results published here

---

## Known limitations and roadmap

**Limitations**
- Public keys come from the server and are not verified out of band, so a malicious server could substitute one. `[TODO: delete this line if you implemented fingerprint verification]`
- No forward secrecy: a leaked long-term private key exposes past files encrypted to it.
- File names and sender/receiver IDs are stored in plaintext.
- Files are limited by Neon's free 1 GB storage and by memory when uploading whole files. `[TODO: add your upload limit]`
- The free hosting tier sleeps when idle, and Socket.io room state in memory resets on restart. Clients must reconnect.
- No automated tests yet.

**Roadmap**
- Key fingerprint verification between users
- Forward secrecy with ephemeral ECDH per session
- Auto-expiring files with a time-to-live column and cleanup job
- Chunked streaming encryption for large files
- Automated tests and CI

---

<details>
<summary>Run locally</summary>

Requirements: Node.js 24 or later and a PostgreSQL database (a free Neon project works).

```bash
git clone https://github.com/Aayu4473/CipherDrop.git
cd CipherDrop
npm install
```

Create a `.env` file in the project root (it is gitignored). Set these variables:

- `DATABASE_URL` (PostgreSQL connection string with `sslmode=require`)
- `JWT_SECRET`
- `PORT`

Check the database connection, then start the server:

```bash
node test_db.js
node server.js
```

Open http://localhost:3000 in two browser windows (one normal, one private) and register two accounts to test the full flow.

</details>

---

## Deployment notes

- **Render (free web service, Singapore):** deploys automatically from the GitHub `main` branch. The service spins down after 15 minutes idle, and the next request takes about a minute.
- **Neon (free PostgreSQL, Singapore):** compute pauses after 5 idle minutes, so the first query after a pause is slower. The database connection uses SSL.
- **Ephemeral disk:** Render's free filesystem is wiped on restart. That is why encrypted files are stored in PostgreSQL and why `security_audit.log` may not persist. Winston also logs to the console, which Render keeps in its log viewer.
- **Secrets:** `DATABASE_URL` and `JWT_SECRET` are set as Render environment variables and are never committed.

---

<details>
<summary>Project structure</summary>

```text
CipherDrop/
├── public/
│   └── index.html        # UI and client-side cryptography (Web Crypto API)
├── server.js             # Express app, REST routes, JWT middleware, Socket.io
├── db.js                 # PostgreSQL connection pool (SSL)
├── logger.js             # Winston audit logger (console + security_audit.log)
├── test_db.js            # Manual database connectivity check
├── package.json
├── package-lock.json
└── .gitignore
```

`security_audit.log` is generated at runtime. `[TODO: confirm it is in .gitignore, and remove secure_uploads/ from the repo if it is no longer used.]`

</details>

---

## Author

**Aayushi Tiwari** - B.Tech Computer Science and Engineering, Government Engineering College Jaipur (2027)

GitHub: [@Aayu4473](https://github.com/Aayu4473) | LinkedIn: [aayushi-tiwari-tech](https://www.linkedin.com/in/aayushi-tiwari-tech) | Portfolio: [aayushitiwari.vercel.app](https://aayushitiwari.vercel.app) | Email: aayushi.tiwari2019@gmail.com
