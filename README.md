# OpenInfer: a web platform for collaborative language model inference

## Team Information

| Team member | Student number | Preferred email address |
| --- | --- | --- |
| Haoyang Feng | 1012921527 | haoyang.feng@mail.utoronto.ca |
| Jialu Song | 1006316586 | jialu.song@mail.utoronto.ca |

## Motivation

Researchers and small teams may own several machines capable of running language models, but those machines differ in memory, inference engine, and availability. Coordinating them by hand requires tracking hardware, model versions, connections, and failures. OpenInfer provides a web interface for registering devices, preparing a session, sending prompts, and following progress. The project explores how a web control plane can simplify this workflow.

## Objectives

1. Let users create accounts and access their own sessions, conversations, and files.
2. Start a model session through a web interface and send prompts in a persistent chat.
3. Stream responses and keep conversations available after they are reopened.
4. Integrate frontend, server, relational data, and file storage in a reproducible application.

The supported local run mode is **`npm run demo:workspace`**. It starts a loopback OpenAI-compatible mock API, so its responses are simulated: no model or GPU runs locally. The server, authentication, database, file endpoints, and chat workflow are application code. The repository also contains an earlier device-simulator pipeline, but it is not the startup path for this report.

## Technical Stack and Architecture

OpenInfer uses the course's separate frontend and backend approach (Option B):

| Component | Implementation | Responsibility |
| --- | --- | --- |
| Frontend | React, TypeScript, Tailwind CSS, shadcn/ui (`web/`) | Account, device, session, request, and chat interfaces |
| Control plane | Express and TypeScript (`server/`) | REST and OpenAI-compatible APIs, validation, authorization, device commands, and live events |
| Relational data | PostgreSQL (`server/migrations/`) | Users, groups, devices, connection tests, sessions, requests, files, and API keys |
| File storage | Configurable S3-compatible bucket (`server/src/storage.ts`) | Uploaded prompts and generated results; database rows hold object references |
| Local model substitute | TypeScript mock API (`simulator/src/mock-api.ts`) | Simulated streamed replies for the workspace demo |

The frontend calls the Express API. In the workspace workflow, the server authenticates the user, records sessions and conversation turns in PostgreSQL, calls the selected backend, and streams reply events to the browser. The local demo points this flow at its loopback mock API. The repository also has WebSocket paths for the earlier device-control workflow. API details are in [`docs/API.md`](docs/API.md).

The database holds structured state and ownership relationships; the object store holds uploaded prompt files and result JSON. This keeps file contents out of relational rows. If S3 settings are omitted, the demo uses process memory for objects, so downloads cease to work after a server restart even though their database records remain. A real bucket is needed to demonstrate persistent cloud storage.

## Features

| Requirement or objective | Implemented behavior |
| --- | --- |
| Authentication and authorization | Email/password registration, login, session cookies, CSRF checks, group-scoped API access, and revocable API keys. Every new account receives its own group; invitations and shared group roles are not implemented. |
| Model sessions | Start a **Local simulated API** session from the Sessions view; a session is required before chatting. |
| Chat and history | Send prompts, see the reply stream, open earlier conversations, and see the model associated with a session. |
| PDF files | Attach a PDF of up to 10 MiB to a chat message; the backend records its association with the conversation and exposes a download endpoint. |
| Device management code | Enrolment, reported hardware, connection tests, and helper behavior exist in the earlier simulator workflow; they are not required for `demo:workspace`. |

The advanced course features are authentication and authorization and real-time streaming. File upload/download is part of the core storage requirement; it is not counted here as an advanced feature. The implementation does not invite other users into a group. The local model reply is fixed mock output, so it cannot support claims about model quality or inference speed.

## User Guide

1. Follow the [Development Guide](#development-guide), open `https://localhost:8443`, choose **Sign in**, then **Create an account**. Use an email address and a password of 12–128 characters. Sign in with the same account on later runs.
2. Open **Sessions**, choose **Local simulated API**, and start a session. The chat composer is available once the session is ready.
3. Open the chat and send a prompt. Watch the simulated reply stream into the conversation. Start another chat or reopen a conversation from the history list to see saved prompts and replies.
4. Optionally attach a PDF of up to 10 MiB with the paperclip control. The file is linked to the chat turn and can be downloaded from the conversation. The **Files** view lists uploaded files.
5. Return to **Sessions** to see the active session or end it. A new session can be started afterward.

<!-- Add screenshots of the main user flows if available. Keep image files in the repository so graders can see them on GitHub. -->

## Development Guide

### Environment and database

Install Node.js 22.18 or newer and `openssl`. From the repository root:

```sh
npm install
npm run demo:workspace
```

Open `https://localhost:8443`. `demo:workspace` starts the local mock API, builds the website and server, creates a self-signed certificate and an embedded PostgreSQL database under `./data` on first launch, and applies versioned migrations in `server/migrations/`. Accept the local certificate in the browser or trust `data/tls.crt`. Create an account through the site; this mode prints no demo credentials. Keep `./data` if you want the local database to survive restarts.

Copy [`.env.example`](.env.example) to `.env` only when overriding defaults, such as setting `DATABASE_URL` for your own PostgreSQL instance or configuring the bucket below. The server applies unapplied migrations at startup. Do not commit `.env` or credentials.

### Cloud storage

For durable uploaded files and result downloads, create an S3-compatible bucket and set `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and, when needed, `S3_REGION` in `.env` as shown in [`.env.example`](.env.example). The bucket must already exist. The server stores object keys in PostgreSQL and uploads the corresponding bytes to the bucket. Without these settings it uses an in-memory object store for local testing; this does **not** satisfy durable cloud storage and loses objects when the process exits.

### Local testing and other run modes

```sh
npm test
```

The root test command runs server, simulator, and website checks, including server tests against a temporary PostgreSQL instance. [`server/README.md`](server/README.md) and [`web/README.md`](web/README.md) describe component checks.

For a separately managed server, configure the HTTPS origin and certificate, PostgreSQL, catalog, and optional bucket using the variables in [`server/README.md`](server/README.md). Then build, migrate, and start the server with the commands documented there.

## Deployment Information

Live application: [https://openinfer.ddxxlao.xyz/app](https://openinfer.ddxxlao.xyz/app).

The deployed application uses an S3 bucket for file storage. The local demo uses process memory for files unless S3 settings are supplied as described in the [Development Guide](#cloud-storage).

<!-- Add the hosting platform, database service, and any deployment-specific setup needed to reproduce the live environment. -->

## AI Assistance & Verification

The [project proposal](openinfer-proposal.md) records that the team used Claude Code and ChatGPT to discuss architecture and scope. In particular, the team evaluated advice to separate the essential workflow from optional group permissions and more complex orchestration. The repository includes tests for server, simulator, and frontend behavior; the local workspace demo exercises account creation, session start, chat streaming, conversation history, and PDF handling. These checks establish behavior of the application with a simulated model, not real-model throughput.

<!-- Add one representative AI mistake or limitation, the team's correction and verification, and a link to ai-session.md. Do not invent an interaction. -->

## Individual Contributions

<!-- Haoyang should describe his completed work here. The proposal lists intended ownership, not final contributions. -->

| Team member | Specific completed contributions |
| --- | --- |
| Haoyang Feng |  |
| Jialu Song | Created the local mock API; fixed frontend behavior; tested features; wrote documentation; and modified the interface styling. |

## Lessons Learned and Concluding Remarks

The team found that regular collaboration and integration helped turn separately developed frontend and backend work into a usable application. AI assistance made parts of the development workflow easier, particularly exploration and repetitive implementation, while the team remained responsible for reviewing the result. The team chose a separate React frontend with Express rather than Next.js. The team expected Express to have lower deployment cost for this project's server needs; this is a design judgment, not a measured cost comparison. The local mock makes the complete chat workflow reproducible without a model or GPU. Group sharing and physical-hardware evaluation remain future work.

## Video Demo

[Watch the video demo on Google Drive](https://drive.google.com/file/d/1SPkdr6B1IfC5mtFwbPj31mXkdS5DLywQ/view?usp=sharing).
