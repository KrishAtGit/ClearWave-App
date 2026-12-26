# ClearWave

ClearWave helps producers get paid when a released song uses their sample.

1. **Upload** the original audio (WAV, MP3, FLAC, OGG, AIFF or M4A, up to 20 MB).
2. **Match** it against released songs with ACRCloud: title, artists, label, writers and where the sample plays.
3. **Estimate** what you are owed from a stream count and your share.
4. **Propose** a fee to the rights holder. ClearWave writes the email with your payment link, and you send it from your own email app.

Sign-in is by emailed link, so there are no passwords.

## Stack

| Part | Built with |
| --- | --- |
| Backend | FastAPI, SQLAlchemy, Alembic, Postgres |
| Frontend | React, TypeScript, Vite |
| Audio files | Azure Blob Storage (Azurite in development) |
| Hosting | One Docker image on Azure Container Apps, Terraform in `infra/` |

## Run it locally

You need Docker, [uv](https://docs.astral.sh/uv/) and Node 24.

```sh
docker compose up -d            # Postgres on 5433, Azurite on 10000

cd backend
cp .env.example .env            # skip if you already have one
uv run alembic upgrade head
uv run uvicorn app.main:app --reload

cd frontend                     # in a second terminal, from the project root
npm install
npm run dev                     # http://localhost:5173
```

With the default settings the sign-in link is printed in the backend terminal, and every upload matches the same two made-up songs.

## Settings

The backend reads these from the environment or `backend/.env`. All have the prefix `CLEARWAVE_`. `backend/app/config.py` has the full list.

| Setting | Use |
| --- | --- |
| `MATCHER` | `fake` or `acrcloud`. The second needs `ACR_HOST`, `ACR_ACCESS_KEY` and `ACR_ACCESS_SECRET` |
| `MAILER` | `console` or `resend`. The second needs `RESEND_API_KEY`, and `MAIL_FROM` on a domain verified with Resend |
| `DATABASE_URL`, `STORAGE_CONNECTION_STRING` | Default to the Docker services above |
| `FRONTEND_ORIGIN` | Public address of the site, used in sign-in links |

## Checks

```sh
cd backend && uv run pytest
cd frontend && npm run lint && npm run build
```

## Deploy

Every push to `main` runs the checks, builds the image and deploys it to Azure. Migrations run when the container starts.
