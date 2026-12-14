# POS Enterprise — Backend Django REST & PostgreSQL

Backend officiel aligné sur le contrat `/api/v1/*` du frontend React (`src/services/apiClient.ts` & `src/types/domain.ts`).

## Démarrage rapide (Docker + PostgreSQL 16)

1. Copier `.env.example` vers `.env` et renseigner `DJANGO_SECRET_KEY`, `POSTGRES_PASSWORD`, `CORS_ALLOWED_ORIGINS` et `SEED_USER_PASSWORD`.
2. Lancer PostgreSQL et l'API :
   ```bash
   docker compose up --build -d
   ```
3. Initialiser les données multi-sociétés (optionnel pour recette) :
   ```bash
   docker compose exec api python manage.py seed_demo
   ```
4. Côté frontend React (`.env` racine) :
   ```env
   VITE_API_MODE=django
   VITE_DJANGO_API_URL=http://localhost:8000/api/v1
   ```

## Démarrage local (Python 3.11+)

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_demo
python manage.py test tests
python manage.py runserver 0.0.0.0:8000
```
