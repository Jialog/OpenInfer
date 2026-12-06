# OpenInfer: a web platform for collaborative language model inference

## Team Information

| Team member | Student number | Preferred email address |
| --- | --- | --- |
| Haoyang Feng | 1012921527 | haoyang.feng@mail.utoronto.ca |
| Jialu Song | 1006316586 | jialu.song@mail.utoronto.ca |

## Motivation

Researchers and small teams may own several machines capable of running language models, but those machines differ in memory, inference engine, and availability. Coordinating them by hand requires tracking hardware, model versions, connections, and failures. We built OpenInfer to provide a web interface for registering devices, preparing a session, sending prompts, and following progress. We wanted to explore how a web control plane could simplify this workflow.

## Objectives

1. Let users create accounts and access their own sessions, conversations, and files.
2. Start a model session through a web interface and send prompts in a persistent chat.
3. Stream responses and keep conversations available after they are reopened.
4. Integrate frontend, server, relational data, and file storage in a reproducible application.

We support **`npm run demo:workspace`** as the local run mode. It starts a loopback OpenAI-compatible mock API, so its responses are simulated: no model or GPU runs locally. Our server, authentication, database, file endpoints, and chat workflow are application code. We also keep an earlier device-simulator pipeline in the repository, but it is not the startup path for this report.

## Technical Stack and Architecture

We use the course's separate frontend and backend approach (Option B):

| Component | Implementation | Responsibility |
| --- | --- | --- |
| Frontend | React, TypeScript, Tailwind CSS, shadcn/ui (`web/`) | Account, device, session, request, and chat interfaces |
| Control plane | Express and TypeScript (`server/`) | REST and OpenAI-compatible APIs, validation, authorization, device commands, and live events |
| Relational data | PostgreSQL (`server/migrations/`) | Users, groups, devices, connection tests, sessions, requests, files, and API keys |
| File storage | Configurable S3-compatible bucket (`server/src/storage.ts`) | Uploaded prompts and generated results; database rows hold object references |
| Local model substitute | TypeScript mock API (`simulator/src/mock-api.ts`) | Simulated streamed replies for the workspace demo |

Our frontend calls the Express API. In the workspace workflow, our server authenticates the user, records sessions and conversation turns in PostgreSQL, calls the selected backend, and streams reply events to the browser. For the local demo, we point this flow at our loopback mock API. We also have WebSocket paths for the earlier device-control workflow. We document the API in [`docs/API.md`](docs/API.md).

We keep structured state and ownership relationships in PostgreSQL, and uploaded prompt files and result JSON in object storage. This keeps file contents out of relational rows. If S3 settings are omitted, our local demo uses process memory for objects, so downloads cease to work after a server restart even though their database records remain. We use a real bucket for persistent cloud storage in the deployed application.

## Features

| Requirement or objective | Implemented behavior |
| --- | --- |
| Authentication and authorization | Email/password registration, login, session cookies, CSRF checks, group-scoped API access, and revocable API keys. Every new account receives its own group; invitations and shared group roles are not implemented. |
| Model sessions | Start a **Local simulated API** session from the Sessions view; a session is required before chatting. |
| Chat and history | Send prompts, see the reply stream, open earlier conversations, and see the model associated with a session. |
| PDF files | Attach a PDF of up to 10 MiB to a chat message; the backend records its association with the conversation and exposes a download endpoint. |
| Device management code | Enrolment, reported hardware, connection tests, and helper behavior exist in the earlier simulator workflow; they are not required for `demo:workspace`. |

Our advanced course features are authentication and authorization and real-time streaming. We treat file upload/download as part of the core storage requirement, not as an advanced feature. We have not implemented invitations into a shared group. Our local model reply is fixed mock output, so we cannot use it to claim anything about model quality or inference speed.

## User Guide

1. Follow the [Development Guide](#development-guide), open `https://localhost:8443`, choose **Sign in**, then **Create an account**. Use an email address and a password of 12–128 characters. Sign in with the same account on later runs.
2. Open **Sessions**, choose **Local simulated API**, and start a session. The chat composer is available once the session is ready.
3. Open the chat and send a prompt. Watch the simulated reply stream into the conversation. Start another chat or reopen a conversation from the history list to see saved prompts and replies.
4. Optionally attach a PDF of up to 10 MiB with the paperclip control. The file is linked to the chat turn and can be downloaded from the conversation. The **Files** view lists uploaded files.
5. Return to **Sessions** to see the active session or end it. A new session can be started afterward.

![An earlier deployed workspace showing the active Inkling session and its two GPU devices.](docs/images/workspace-models.png)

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

We use an S3 bucket for file storage in the deployed application. Our local demo uses process memory for files unless S3 settings are supplied as described in the [Development Guide](#cloud-storage).

The hosted demo runs Express and PostgreSQL on a Linux VM, behind Cloudflare and Caddy. The PDF bucket uses Cloudflare R2. GPU-backed sessions depend on two running llama.cpp hosts. The course demo GPU services were stopped after the presentation to free the machines for experiments. Use the local workspace instructions above for grading.

## AI Assistance & Verification

We used AI to explore how to deploy the two GPU hosts and to diagnose an interrupted inference stream. An early deployment suggestion could return a model response without using the second GPU. We checked the engine log for local and remote allocations and matched a generated answer to its PostgreSQL request. For the stream failure we used service logs and regression tests covering disconnects during and after generation. The original prompts, response summaries and verification steps are in [our AI interaction record](ai-session.md).


## Individual Contributions

| Team member | Specific completed contributions |
| --- | --- |
| Haoyang Feng | Built the control plane and device simulator, integrated multi-model sessions and GPU pairing, and implemented PDF storage and chat attachments. See commits `0489683`, `e60bde1` and `cc98010`. |
| Jialu Song | Created the local mock API; fixed frontend behavior; tested features; wrote documentation; and modified the interface styling. |

## Lessons Learned and Concluding Remarks

We found that regular collaboration and integration helped us turn separately developed frontend and backend work into a usable application. AI assistance made parts of our development workflow easier, particularly exploration and repetitive implementation, while we remained responsible for reviewing the result. We chose a separate React frontend with Express instead of Next.js because we expected Express to have lower deployment cost for our server needs; we did not measure the cost difference. Our local mock makes the complete chat workflow reproducible without a model or GPU. We would like to add group sharing and benchmark physical GPU performance in future work.

## Video Demo

[Watch the video demo on Google Drive](https://drive.google.com/file/d/1SPkdr6B1IfC5mtFwbPj31mXkdS5DLywQ/view?usp=sharing).
