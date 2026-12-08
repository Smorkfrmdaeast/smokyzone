# Smoky Zone — Supabase migration preparation

This branch is intentionally separate from `main`. It does not change the live site or remove Firebase.

## Target architecture
- Hosting: existing Vercel project `smokyzone`
- Sign-in: Supabase Auth using Google OAuth (Google remains the identity provider)
- Database: Supabase Postgres
- Media: Supabase Storage bucket `smokyzone-media`
- Public visitors: read published site configuration and media
- Owner accounts: only the approved owner Google accounts may write site configuration or upload/update/delete media

## Current status
- [x] Isolated preparation branch created
- [x] Initial SQL schema and row/storage policies drafted
- [ ] Create the Supabase project in the owner's account
- [ ] Configure Google OAuth Web client in Supabase Auth
- [ ] Add Supabase project URL and publishable key to Vercel
- [ ] Apply `supabase/schema.sql` in Supabase SQL Editor
- [ ] Implement and test Supabase Auth adapter against the existing Owner Studio UI
- [ ] Implement data/media migration without deleting Firebase originals
- [ ] Verify public pages, owner login, upload, playback, logout, and rollback
- [ ] Only then switch production traffic/auth

## Important safety rules
1. Do not delete or overwrite Firebase collections, Firebase Auth users, or existing media during migration.
2. Do not commit Supabase service-role keys, Google OAuth client secrets, database passwords, or other secrets.
3. The browser must use only the Supabase publishable/anon key. Service-role credentials must never enter Vite environment variables.
4. Supabase Storage free plan has a per-file upload limit; the schema uses a 50 MiB ceiling. Large media needs a separate capacity plan before migration.
5. The SQL policy allows public reads for website playback. Upload/update/delete are restricted to the two approved, verified Google email accounts.

## Required account-side setup
Create a Supabase project, then in Authentication → Providers → Google configure the Google OAuth Web client. Add the Supabase callback URL shown by the dashboard to the Google Cloud OAuth client's authorized redirect URIs. Set the website URL and allowed redirect URL to `https://smokyzone.vercel.app`.

After the project exists, provide only the project URL and publishable key for Vercel configuration. Enter the Google OAuth client secret directly in the Supabase dashboard; do not send it in chat.
