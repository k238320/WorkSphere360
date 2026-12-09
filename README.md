# WorkSphere 360 — Backend

> **Project & Resource Management System** for software development organizations.  
> Built with **NestJS · MongoDB · Prisma ORM · JWT · Claude AI**

[![NestJS](https://img.shields.io/badge/NestJS-10.x-red?logo=nestjs)](https://nestjs.com)
[![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-green?logo=mongodb)](https://www.mongodb.com/atlas)
[![Prisma](https://img.shields.io/badge/Prisma-ORM-blue?logo=prisma)](https://www.prisma.io)
[![License](https://img.shields.io/badge/License-MIT-yellow)](LICENSE)

---

## 📋 Overview

WorkSphere 360 is a web-based integrated platform that eliminates manual spreadsheet-based operations in software houses by centralizing:

- **Project & Task Management** — lifecycle from sales estimation to delivery
- **Resource Allocation Engine** — equal daily hour distribution, 8h/day cap, holiday-aware
- **Attendance Management** — punch-in/out, late marking, half-day detection
- **Leave Management** — apply → approve/reject workflow with balance tracking
- **Asset Management** — assets, categories, vendors, employee assignment
- **AI Task Generation** — upload an SRS document → Claude Sonnet generates tasks automatically
- **Profitability Reporting** — estimated vs actual hours by department

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    React SPA (Frontend)                  │
│              Material UI · Redux · Axios                 │
└──────────────────────┬──────────────────────────────────┘
                       │ REST API (HTTPS)
┌──────────────────────▼──────────────────────────────────┐
│               NestJS Backend (This Repo)                 │
│    13 Feature Modules · JWT Guards · Allocation Engine   │
│         Claude API · Ollama Fallback · Prisma ORM        │
└──────────────────────┬──────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────┐
│              MongoDB Atlas (55+ Collections)             │
└─────────────────────────────────────────────────────────┘
```

---

## 🧩 Modules

| Module | Description |
|--------|-------------|
| `auth` | JWT authentication, role-based access control (6 roles) |
| `user` | Employee management, profiles, department assignment |
| `project` | Project lifecycle, department hour budgeting, document upload |
| `task` | Task creation under projects, remaining-hour tracking |
| `allocation` | Resource allocation engine — equal daily distribution |
| `attendance` | Punch-in/out, late detection, half-day, attendance reports |
| `emp-leaves` | Leave application, HR approval workflow, balance tracking |
| `holiday` | Public holiday management, calendar integration |
| `asset` | Assets, categories, vendors, employee asset assignment |
| `ollama` | AI task generation (Claude Sonnet primary + Ollama fallback) |
| `report` | Profitability, utilization, and attendance reports |
| `dashboard` | Role-based KPI dashboards |
| `department` | Department CRUD and configuration |

---

## 🚀 Getting Started

### Prerequisites

- Node.js 20.x LTS
- npm 10.x
- MongoDB Atlas account (free M0 tier works)
- Anthropic API key (for AI task generation)

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/k238320/WorkSphere360.git
cd WorkSphere360

# 2. Install dependencies
npm install

# 3. Create environment file
cp .env.example .env
# Edit .env with your values (see Environment Variables section)

# 4. Generate Prisma client
npx prisma generate

# 5. Push schema to MongoDB
npx prisma db push

# 6. (Optional) Seed initial data
npx ts-node --project tsconfig.json prisma/seed.ts

# 7. Start development server
npm run start:dev
```

The API will be available at: `http://localhost:3000`  
API base URL: `http://localhost:3000/api/v1`

---

## ⚙️ Environment Variables

Create a `.env` file in the root directory:

```env
# Database
DATABASE_URL=mongodb+srv://<user>:<pass>@cluster.mongodb.net/worksphere360

# JWT Authentication
JWT_SECRET=your_jwt_secret_here
JWT_REFRESH_SECRET=your_refresh_secret_here
JWT_EXPIRY=15m
JWT_REFRESH_EXPIRY=7d

# AI Task Generation
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-sonnet-4-5

# AI Provider Toggle
# true  → Ollama (local llama3.2) only
# false → Claude API primary, Ollama fallback on error
ENABLE_OLLAMA=false

# Server
PORT=3000
FRONTEND_URL=http://localhost:3001
```

---

## 🤖 AI Task Generation

WorkSphere 360 uses AI to generate implementation tasks from SRS documents.

```
SRS PDF/DOCX Upload
       ↓
  Text Extraction
       ↓
  generateTasks()
   ┌───┴────┐
   │        │
Claude    Ollama
Sonnet   (fallback)
   │        │
   └───┬────┘
       ↓
  Validated Tasks
  (dept name match + budget check)
       ↓
  ai_generation_job + ai_project_task
```

**Toggle via `ENABLE_OLLAMA` env variable:**
- `ENABLE_OLLAMA=false` → Claude Sonnet (recommended, ~$0.15/SRS)
- `ENABLE_OLLAMA=true` → Ollama local model (free, requires Ollama running)

---

## 🔐 User Roles

| Role | Access Level |
|------|-------------|
| Super Admin | Full system access |
| Project Manager | Projects, tasks, allocation oversight |
| Sales Person | Project creation and estimation |
| Team Lead | Resource allocation, task management |
| HR Manager | Attendance, leaves, holidays |
| Employee | Own tasks, attendance, leave application |

---

## 🧪 Running Tests

```bash
# Unit tests
npm run test

# Integration tests
npm run test:e2e

# Test coverage
npm run test:cov
```

---

## 📁 Project Structure

```
src/
├── auth/           # JWT auth, guards, decorators
├── user/           # User & employee management
├── project/        # Project management module
├── task/           # Task management module
├── allocation/     # Resource allocation engine
├── attendance/     # Attendance tracking
├── emp-leaves/     # Leave management
├── holiday/        # Holiday management
├── asset/          # Asset management
├── ollama/         # AI task generation (Claude + Ollama)
├── report/         # Reporting & analytics
├── dashboard/      # Dashboard KPIs
├── department/     # Department configuration
└── app.module.ts   # Root application module

prisma/
├── schema.prisma   # 55+ Prisma models
├── seed.ts         # Initial data seeder
└── seed-attendance.ts  # Attendance data seeder
```

---

## 🌿 Branching Strategy

| Branch | Purpose |
|--------|---------|
| `main` | Production-ready code |
| `develop` | Integration branch for all features |
| `feature/*` | Individual feature development |
| `fix/*` | Bug fixes |
| `release/*` | Release preparation |

---

## 👥 Team

| Name | Role | Roll No |
|------|------|---------|
| Muhammad Syed Iftikhar | Lead Developer | 23K-8320 |
| Sadia Malik | Developer & Tester | 24K-8318 |

**Supervisor:** Asst. Prof. Engr. Abdul Rehman  
**Degree:** MS Software Project Management

---

## 📄 License

This project is licensed under the MIT License.
