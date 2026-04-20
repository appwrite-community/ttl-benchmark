import 'dotenv/config';

function required(name) {
    const value = process.env[name];
    if (!value) {
        throw new Error(`Missing required env var: ${name}. Copy .env.example to .env and fill it in.`);
    }
    return value;
}

export const ENDPOINT = required('APPWRITE_ENDPOINT');
export const PROJECT_ID = required('APPWRITE_PROJECT_ID');
export const API_KEY = required('APPWRITE_API_KEY');

export const DATABASE_ID = 'bench_db';
export const DATABASE_NAME = 'TTL Benchmark';
export const TABLE_ID = 'products';
export const TABLE_NAME = 'Products';

export const TOTAL_ROWS = 10_000;
export const SEED_BATCH_SIZE = 200;
export const FETCH_ITERATIONS = 100_000;
export const PAGE_LIMIT = 25;
export const CACHE_TTL = 300;
