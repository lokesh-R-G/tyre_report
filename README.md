# Tyre Transaction Intelligence

The **Tyre Transaction Intelligence** (Transaction Explorer) is a strictly read-only module for TLCM Pro. It visualizes the historical lifecycle of vehicle tyres through chronological timelines.

This application allows users to select a vehicle and view a deeply reconstructed history of all `INSTALLATION`, `ROTATION`, and `REMOVAL` events. It natively resolves inter-vehicle movements and accurately calculates time and distance (KM) deltas without mutating production data.

---

## Project Structure

This project is decoupled into two separate modules to ensure safety and separation of concerns:

- **/backend**: A Node.js / Express API utilizing a read-only Prisma client configuration (`prisma.$extends`).
- **/frontend**: A Vite + React application utilizing glassmorphism styling and custom CSS.

---

## Prerequisites

- **Node.js**: v18 or newer recommended.
- **npm**: v9 or newer recommended.
- **PostgreSQL Database**: A running instance of the TLCM database.

---

## Installation & Setup

### 1. Backend Setup

Navigate to the `backend` directory, install dependencies, and generate the Prisma client.

```bash
cd backend

# Install all backend dependencies
npm install

# Force install Prisma dependencies to ensure the CLI matches the client version
npm install @prisma/client@5.22.0 prisma@5.22.0 --force

# Generate the Prisma client
npx prisma generate
```

**Environment Variables:**
Create a `.env` file in the `backend` directory and add your connection string. For absolute safety, it is highly recommended to use a PostgreSQL user that only has `SELECT` privileges.

```env
# backend/.env
DATABASE_URL="postgresql://user:password@localhost:5432/tlcm_db?schema=public"
PORT=3001
```

### 2. Frontend Setup

Navigate to the `frontend` directory and install its dependencies.

```bash
cd ../frontend

# Install all frontend dependencies
npm install
```

---

## Running the Application

You need to run both the backend API and the frontend UI concurrently in separate terminal windows.

### Starting the Backend (API)

```bash
cd backend
npm run start
```
*The server will start listening on port `3001` (e.g., `http://localhost:3001`).*

### Starting the Frontend (UI)

```bash
cd frontend
npm run dev
```
*Vite will start the development server, usually on port `5173` or `5174`. Open the provided `localhost` URL in your web browser to view the application.*

---

## Architectural Notes

- **Read-Only Protection**: The backend enforces structural read-only guarantees at the repository level. `prisma.$extends` interceptors will immediately throw a hard runtime error if any `create`, `update`, `delete`, or raw query mutation is attempted. 
- **Type Safety**: The backend timeline aggressively restricts type mapping to the explicitly declared `NormalizedTransactionEvent`, stripping away unbounded payload fields (`any`) to prevent data leaking.
- **Position UUID Resolution**: The backend reconstructs string-based rotations into precise `VehiclePositionTemplate` UUID mappings on the fly.
