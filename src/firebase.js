import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serviceAccountPath = path.resolve(__dirname, '../serviceAccountKey.json');

let app;
let db;

try {
    if (!fs.existsSync(serviceAccountPath)) {
        console.error('CRITICAL: serviceAccountKey.json not found in the root directory.');
        console.error('Please generate it from Firebase Console -> Project Settings -> Service Accounts.');
        process.exit(1);
    }

    const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'));

    app = initializeApp({
        credential: cert(serviceAccount),
    });

    db = getFirestore(app);

    console.log('Firebase Admin initialized successfully with Firestore.');
} catch (error) {
    console.error('Error initializing Firebase Admin:', error);
    process.exit(1);
}

// The default app id used in the chaosprep app
export const CHAOSPREP_APP_ID = 'default-app-id';

export { db };

