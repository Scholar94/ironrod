import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.disable('x-powered-by');

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Optional runtime override for Firebase web config via environment variables
app.get('/segun-success-app/src/firebase-config.js', (req, res, next) => {
  if (!process.env.FIREBASE_API_KEY) {
    return next();
  }
  const config = {
    apiKey: process.env.FIREBASE_API_KEY || '',
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || '',
    projectId: process.env.FIREBASE_PROJECT_ID || '',
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || '',
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '',
    appId: process.env.FIREBASE_APP_ID || '',
    measurementId: process.env.FIREBASE_MEASUREMENT_ID || ''
  };
  res.type('application/javascript; charset=utf-8');
  res.send(`window.SEGUN_SUCCESS_FIREBASE_CONFIG = Object.freeze(${JSON.stringify(config, null, 2)});\n`);
});

app.use(
  '/segun-success-app',
  express.static(path.join(__dirname, 'segun-success-app'), {
    index: 'index.html',
    setHeaders(res, filePath) {
      if (filePath.endsWith('.webmanifest')) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      } else if (filePath.endsWith('.b64')) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
    }
  })
);

app.get(['/', '/index.html'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`SEGUN SUCCESS Business Suite listening on http://${HOST}:${PORT}`);
});
