# Posada CROM 🎄 (Netlify + MongoDB Atlas)
Local: `npm install` → copia `.env.example` a `.env` → `npm start` → http://localhost:3000/admin
Netlify: importa el repo de GitHub; variables: MONGODB_URI, ADMIN_PASSWORD, SESSION_SECRET, BASE_URL (tu URL de netlify), MAPS_URL.
Atlas: Network Access → permitir 0.0.0.0/0.

## Vercel (alternativa)
Importa el repo en vercel.com con tu GitHub, framework "Other", y agrega las mismas variables de entorno. `vercel.json` y `api/index.js` ya están listos.
