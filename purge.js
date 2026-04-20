import { Client, TablesDB } from 'node-appwrite';
import { ENDPOINT, PROJECT_ID, API_KEY, DATABASE_ID, TABLE_ID } from './config.js';

const client = new Client()
    .setEndpoint(ENDPOINT)
    .setProject(PROJECT_ID)
    .setKey(API_KEY);

const db = new TablesDB(client);

await db.updateTable({
    databaseId: DATABASE_ID,
    tableId: TABLE_ID,
    purge: true
});
console.log('cache purged');
