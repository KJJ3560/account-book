// 로컬 실행용 서버: npm run dev / npm start
import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { app, configError } from './app.js';

if (configError) {
  console.error('[server]', configError);
  process.exit(1);
}

const PORT = process.env.PORT || 3001;
// 기본은 이 컴퓨터에서만 접속 가능 (같은 와이파이의 다른 기기에서 접근 불가)
const HOST = process.env.HOST || '127.0.0.1';

// 빌드된 화면(dist)이 있으면 함께 제공 (npm start 용)
const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/', (req, res) => res.redirect('/expenses.html'));
}

app.listen(PORT, HOST, () => {
  console.log(`[server] API 서버 실행 중: http://${HOST}:${PORT}`);
});
