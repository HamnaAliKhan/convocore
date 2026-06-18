# 💬 ConvoCore — WhatsApp-Style Chat App

<div align="center">

**A full-stack chat application with a BCNF-oriented PostgreSQL backend**

*Built as a complete Database Management System (DBMS) project with conceptual, logical, and physical design implementation.*

[Features](#-features) • [Database Design](#-database-design-overview) • [Installation](#-installation) • [Running the App](#-running-the-application) • [Schema](#-database-schema-and-tables) • [Authors](#-authors)

</div>

---

## 📖 About

**ConvoCore** is a WhatsApp-style chat application using:
- **Frontend:** React + TypeScript + Vite
- **Backend:** Node.js + Express + Socket.IO
- **DBMS:** PostgreSQL (managed through **pgAdmin**)

This project was built for DBMS learning and implementation quality. It demonstrates:
- Conceptual, logical, and physical database design
- BCNF-oriented normalization with proper relational decomposition
- Use of PK, FK, UNIQUE, CHECK, and trigger-based business rules
- Practical SQL integration in a realistic real-time chat workflow

---

## ✨ Features

### 🔐 User & Presence
- Signup/login with hashed passwords
- Online/offline state with `is_online` and `last_seen_at`
- Profile updates and account metadata

### 👥 Contacts & Sidebar
- Add contacts by username/phone
- Duplicate contact prevention through DB constraints
- Sidebar-ready chat/user data via SQL views

### 💬 Messaging
- One-to-one and group message flows
- Message status (`sent`, `delivered`, `seen`)
- Edit, reply, delete-for-me, delete-for-everyone support

### 👨‍👩‍👧 Groups
- Group chat creation
- Participant role handling (`admin`, `member`)
- Membership and unread-count tracking

### ⚡ Realtime
- Per-message emoji reactions
- Socket.IO events for new/updated messages and participant changes

### 🧠 DBMS Concepts Demonstrated
- Unnormalized data for anomaly proof (`raw_chat_log`)
- Normalized schema with FK/UK/CHECK constraints
- Trigger functions and views
- Sample data and SQL query set for practical verification

---

## 🧱 Architecture

- `frontend/` → React app (UI, pages, chat components, API client)
- `backend/` → Express API, Socket.IO server, PostgreSQL schema/query scripts, DBMS documentation

Application flow:
1. Frontend calls REST APIs for auth/data operations.
2. Backend validates and writes to PostgreSQL.
3. Socket events push real-time updates to clients.

---

## 🛠️ Tech Stack

| Layer | Technology |
|------|------------|
| Frontend | React, TypeScript, Vite, Tailwind |
| Backend | Node.js, Express, Socket.IO |
| Database | PostgreSQL |
| DB Tooling | pgAdmin |
| Auth | JWT + bcrypt |

---

## 📂 Project Structure

```text
convocore-chat/
├── frontend/
│   ├── src/
│   ├── public/
│   ├── package.json
│   └── vite/ts/tailwind config files
│
├── backend/
│   ├── server.js
│   ├── schema.sql
│   ├── query.sql
│   ├── anomalies.sql
│   └── setup.txt
│
└── README.md
```

---

## 📦 Installation

### Prerequisites

- Node.js (LTS recommended)
- npm
- PostgreSQL
- pgAdmin

### 1) Clone

```bash
git clone <your-repo-url>
cd convocore-chat
```

### 2) Backend setup

```bash
cd backend
npm install
```

Create `backend/.env`:

```env
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=your_password
DB_NAME=Convocore
JWT_SECRET=your_jwt_secret
PORT=4000
```

### 3) Frontend setup

```bash
cd ../frontend
npm install
```

---

## ▶ Running the Application

### Start backend

```bash
cd backend
npm run dev
```

### Start frontend

```bash
cd frontend
npm run dev
```

Frontend runs on Vite dev server (typically `http://localhost:8080`) and backend on port `4000` unless changed.

---

## 🗄️ Database Design Overview

Database scripts are in `backend/`:

1. Run `schema.sql` in pgAdmin
2. Run `query.sql` in pgAdmin
3. (Optional) Run `anomalies.sql` for anomaly/constraint screenshots

Core normalized tables:
- `profiles`
- `subscription_plans`
- `contacts`
- `chats`
- `chat_participants`
- `messages`
- `message_reactions`
- `message_deletions`

Anomaly-demo table:
- `raw_chat_log` (intentionally unnormalized)

This supports:
- conceptual ER/EER mapping
- logical normalization proof
- physical constraints + indexes

---

## 🗄️ Database Schema and Tables

| Table | Purpose |
|------|---------|
| `profiles` | User account and presence data |
| `subscription_plans` | Plan pricing and group limits |
| `contacts` | Per-user contact list |
| `chats` | Chat metadata (individual/group) |
| `chat_participants` | User-chat membership relation |
| `messages` | Message data |
| `message_reactions` | Reactions per user per message |
| `message_deletions` | Delete-for-me behavior per user/message |
| `raw_chat_log` | Unnormalized anomaly demonstration table |

---

## 🧪 Useful Demo Endpoint

Backend includes a demo endpoint to intentionally trigger and return normalized-constraint errors:

- `POST /api/demo/normalized-constraints`

Useful for report screenshots (FK, UNIQUE, CHECK violations).

---

## 👥 Authors

* Developed and maintained by [Amna Mohsin](https://github.com/amna-mohsin)
* Contributors: [Hamna ALi Khan](https://github.com/HamnaAliKhan) , [Arsalna Shaikh](https://github.com/Arsalna-Shaikh),[Ayesha Amir](https://github.com/AYESHAAMIR01)
* For collaborations or inquiries, connect on [LinkedIn](https://www.linkedin.com/in/amna-m98/)

---

## 📝 Academic Use Note

This repository is prepared for educational use under CT-261 (DBMS).  
If reused, credit the original authors and follow your institution’s academic integrity policy.
