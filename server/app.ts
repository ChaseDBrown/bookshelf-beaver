import Fastify from 'fastify';
import type { Holding, List, MediaType, Title } from '../src/domain/types';
import {
  BackupError,
  buildBackupFilename,
  MAX_BACKUP_SIZE_BYTES,
  saveSafetySnapshot,
  validateBackupBuffer,
} from './backup';
import { createDatabase, DEFAULT_DATABASE_PATH } from './db';
import {
  createGoogleDriveService,
  GoogleDriveError,
  type GoogleDriveServiceOptions,
} from './gdrive';
import {
  ImporterError,
  importCalibreLibrary,
  importMp3Folder,
} from './importers';
import {
  createMetadataService,
  type MetadataServiceOptions,
} from './metadata';

const VALID_MEDIA_TYPES = new Set<MediaType>([
  'movie',
  'tv',
  'book',
  'game',
  'music',
]);

export interface BuildAppOptions {
  databasePath?: string;
  logger?: boolean;
  metadata?: MetadataServiceOptions;
  googleDrive?: GoogleDriveServiceOptions;
}

export function buildApp(options: BuildAppOptions = {}) {
  const dbPath = options.databasePath ?? process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH;
  const repo = createDatabase(dbPath);
  const metadataService = createMetadataService(options.metadata);
  const gdriveService = createGoogleDriveService(dbPath, options.googleDrive);
  const app = Fastify({ logger: options.logger ?? false });

  const binaryBodyLimit = MAX_BACKUP_SIZE_BYTES + 1024 * 1024;
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: binaryBodyLimit },
    (_req, body, done) => done(null, body),
  );
  app.addContentTypeParser(
    'application/x-sqlite3',
    { parseAs: 'buffer', bodyLimit: binaryBodyLimit },
    (_req, body, done) => done(null, body),
  );

  app.addHook('onClose', async () => {
    repo.close();
  });

  app.get('/api/health', async () => {
    return { ok: true };
  });

  app.get('/api/collection', async () => {
    return repo.getCollection();
  });

  // Titles
  app.get('/api/titles', async () => {
    return repo.listTitles();
  });

  app.get<{ Params: { id: string } }>('/api/titles/:id', async (req, reply) => {
    const title = repo.getTitle(req.params.id);
    if (!title) {
      return reply.code(404).send({ error: `Title "${req.params.id}" not found` });
    }
    return title;
  });

  app.post<{ Body: Title }>('/api/titles', async (req, reply) => {
    const body = req.body;
    if (!body || typeof body.id !== 'string' || typeof body.title !== 'string') {
      return reply.code(400).send({ error: 'Invalid title payload' });
    }
    const created = repo.createTitle(body);
    return reply.code(201).send(created);
  });

  app.put<{ Body: Title[] }>('/api/titles', async (req, reply) => {
    if (!Array.isArray(req.body)) {
      return reply.code(400).send({ error: 'Expected array of titles' });
    }
    return repo.replaceTitles(req.body);
  });

  app.put<{ Params: { id: string }; Body: Title }>('/api/titles/:id', async (req, reply) => {
    const body = req.body;
    if (!body || typeof body.title !== 'string') {
      return reply.code(400).send({ error: 'Invalid title payload' });
    }
    const updated = repo.updateTitle(req.params.id, body);
    if (!updated) {
      return reply.code(404).send({ error: `Title "${req.params.id}" not found` });
    }
    return updated;
  });

  app.delete<{ Params: { id: string } }>('/api/titles/:id', async (req, reply) => {
    const deleted = repo.deleteTitle(req.params.id);
    if (!deleted) {
      return reply.code(404).send({ error: `Title "${req.params.id}" not found` });
    }
    return reply.code(204).send();
  });

  // Holdings
  app.post<{ Params: { id: string }; Body: Holding }>(
    '/api/titles/:id/holdings',
    async (req, reply) => {
      const body = req.body;
      if (!body || typeof body.id !== 'string' || typeof body.platformOrFormat !== 'string') {
        return reply.code(400).send({ error: 'Invalid holding payload' });
      }
      const created = repo.createHolding(req.params.id, body);
      if (!created) {
        return reply.code(404).send({ error: `Title "${req.params.id}" not found` });
      }
      return reply.code(201).send(created);
    },
  );

  app.put<{ Params: { id: string; holdingId: string }; Body: Holding }>(
    '/api/titles/:id/holdings/:holdingId',
    async (req, reply) => {
      const body = req.body;
      if (!body || typeof body.platformOrFormat !== 'string') {
        return reply.code(400).send({ error: 'Invalid holding payload' });
      }
      const updated = repo.updateHolding(req.params.id, req.params.holdingId, body);
      if (!updated) {
        return reply
          .code(404)
          .send({ error: `Holding "${req.params.holdingId}" on title "${req.params.id}" not found` });
      }
      return updated;
    },
  );

  app.delete<{ Params: { id: string; holdingId: string } }>(
    '/api/titles/:id/holdings/:holdingId',
    async (req, reply) => {
      const deleted = repo.deleteHolding(req.params.id, req.params.holdingId);
      if (!deleted) {
        return reply
          .code(404)
          .send({ error: `Holding "${req.params.holdingId}" on title "${req.params.id}" not found` });
      }
      return reply.code(204).send();
    },
  );

  // Lists
  app.get('/api/lists', async () => {
    return repo.listLists();
  });

  app.put<{ Body: List[] }>('/api/lists', async (req, reply) => {
    if (!Array.isArray(req.body)) {
      return reply.code(400).send({ error: 'Expected array of lists' });
    }
    return repo.replaceLists(req.body);
  });

  app.post<{ Body: List }>('/api/lists', async (req, reply) => {
    const body = req.body;
    if (!body || typeof body.id !== 'string' || typeof body.name !== 'string') {
      return reply.code(400).send({ error: 'Invalid list payload' });
    }
    const created = repo.createList(body);
    return reply.code(201).send(created);
  });

  app.delete<{ Params: { id: string } }>('/api/lists/:id', async (req, reply) => {
    const deleted = repo.deleteList(req.params.id);
    if (!deleted) {
      return reply.code(404).send({ error: `List "${req.params.id}" not found` });
    }
    return reply.code(204).send();
  });

  // Shelves
  app.get('/api/shelves', async () => {
    return repo.listShelves();
  });

  app.put<{ Body: string[] }>('/api/shelves', async (req, reply) => {
    if (!Array.isArray(req.body)) {
      return reply.code(400).send({ error: 'Expected array of shelf names' });
    }
    return repo.replaceShelves(req.body);
  });

  app.post<{ Body: { name: string } }>('/api/shelves', async (req, reply) => {
    const name = req.body?.name?.trim();
    if (!name) {
      return reply.code(400).send({ error: 'Shelf name is required' });
    }
    const created = repo.createShelf(name);
    return reply.code(201).send({ name: created });
  });

  app.delete<{ Params: { name: string } }>('/api/shelves/:name', async (req, reply) => {
    const decodedName = decodeURIComponent(req.params.name);
    const deleted = repo.deleteShelf(decodedName);
    if (!deleted) {
      return reply.code(404).send({ error: `Shelf "${decodedName}" not found` });
    }
    return reply.code(204).send();
  });

  // Reset
  app.post('/api/reset', async () => {
    return repo.resetToSeed();
  });

  // Backup & Restore
  app.get('/api/backup/export', async (_req, reply) => {
    const buffer = repo.exportSnapshotBuffer();
    const filename = buildBackupFilename();
    return reply
      .header('Content-Type', 'application/x-sqlite3')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .send(buffer);
  });

  app.post('/api/backup/restore/inspect', async (req, reply) => {
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    try {
      const validated = validateBackupBuffer(buffer);
      return {
        counts: validated.counts,
        sizeBytes: validated.sizeBytes,
      };
    } catch (err) {
      if (err instanceof BackupError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      const msg = err instanceof Error ? err.message : 'Invalid backup file.';
      return reply.code(400).send({ error: msg });
    }
  });

  app.post('/api/backup/restore', async (req, reply) => {
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    try {
      const validated = validateBackupBuffer(buffer);
      const safetySnapshot = saveSafetySnapshot(repo);
      const collection = repo.replaceCollection(validated.collection);
      return {
        collection,
        counts: validated.counts,
        safetySnapshot,
      };
    } catch (err) {
      if (err instanceof BackupError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      const msg = err instanceof Error ? err.message : 'Failed to restore backup.';
      return reply.code(400).send({ error: msg });
    }
  });

  // Google Drive Backup & Restore
  const handleDriveError = (reply: import('fastify').FastifyReply, err: unknown, fallback: string) => {
    if (err instanceof GoogleDriveError || err instanceof BackupError) {
      return reply.code(err.statusCode).send({ error: err.message });
    }
    const msg = err instanceof Error ? err.message : fallback;
    return reply.code(500).send({ error: msg });
  };

  app.get('/api/gdrive/status', async () => {
    return gdriveService.getStatus();
  });

  app.get('/api/gdrive/auth-url', async (_req, reply) => {
    try {
      return { url: gdriveService.createAuthUrl() };
    } catch (err) {
      return handleDriveError(reply, err, 'Failed to start Google Drive authorization.');
    }
  });

  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>(
    '/api/gdrive/callback',
    async (req, reply) => {
      if (req.query.error) {
        return reply
          .code(400)
          .header('Content-Type', 'text/html; charset=utf-8')
          .send(
            '<!doctype html><html><body><h2>Google Drive connection cancelled</h2><p>You can close this window and return to Bookshelf Beaver.</p></body></html>',
          );
      }
      try {
        await gdriveService.handleCallback(req.query.code ?? '', req.query.state ?? '');
        return reply
          .code(200)
          .header('Content-Type', 'text/html; charset=utf-8')
          .send(
            '<!doctype html><html><body><h2>Google Drive connected</h2><p>You can close this window and return to Bookshelf Beaver.</p><script>if(window.opener){window.opener.postMessage({type:"gdrive-connected"},"*");window.close();}</script></body></html>',
          );
      } catch (err) {
        return handleDriveError(reply, err, 'Failed to complete Google Drive authorization.');
      }
    },
  );

  app.post('/api/gdrive/disconnect', async (_req, reply) => {
    try {
      return gdriveService.disconnect();
    } catch (err) {
      return handleDriveError(reply, err, 'Failed to disconnect Google Drive.');
    }
  });

  app.get<{ Querystring: { parentId?: string } }>('/api/gdrive/folders', async (req, reply) => {
    try {
      const folders = await gdriveService.listFolders(req.query.parentId);
      return { folders };
    } catch (err) {
      return handleDriveError(reply, err, 'Failed to list Google Drive folders.');
    }
  });

  app.post<{ Body: { name?: string; parentId?: string } }>(
    '/api/gdrive/folders',
    async (req, reply) => {
      try {
        const folder = await gdriveService.createFolder(
          req.body?.name ?? '',
          req.body?.parentId,
        );
        return reply.code(201).send(folder);
      } catch (err) {
        return handleDriveError(reply, err, 'Failed to create Google Drive folder.');
      }
    },
  );

  app.put<{ Body: { id?: string; name?: string } }>('/api/gdrive/folder', async (req, reply) => {
    try {
      return gdriveService.selectFolder({
        id: req.body?.id ?? '',
        name: req.body?.name ?? '',
      });
    } catch (err) {
      return handleDriveError(reply, err, 'Failed to select Google Drive folder.');
    }
  });

  app.post('/api/gdrive/backups', async (_req, reply) => {
    try {
      const buffer = repo.exportSnapshotBuffer();
      const filename = buildBackupFilename();
      const file = await gdriveService.uploadBackup(buffer, filename);
      return reply.code(201).send(file);
    } catch (err) {
      return handleDriveError(reply, err, 'Failed to upload Backup to Google Drive.');
    }
  });

  app.get('/api/gdrive/backups', async (_req, reply) => {
    try {
      const backups = await gdriveService.listBackups();
      return { backups };
    } catch (err) {
      return handleDriveError(reply, err, 'Failed to list Google Drive Backups.');
    }
  });

  app.delete<{ Params: { fileId: string } }>('/api/gdrive/backups/:fileId', async (req, reply) => {
    try {
      await gdriveService.deleteBackup(req.params.fileId);
      return reply.code(204).send();
    } catch (err) {
      return handleDriveError(reply, err, 'Failed to delete Google Drive Backup.');
    }
  });

  app.post<{ Params: { fileId: string } }>(
    '/api/gdrive/backups/:fileId/inspect',
    async (req, reply) => {
      try {
        const buffer = await gdriveService.downloadBackup(req.params.fileId);
        const validated = validateBackupBuffer(buffer);
        return {
          counts: validated.counts,
          sizeBytes: validated.sizeBytes,
        };
      } catch (err) {
        return handleDriveError(reply, err, 'Failed to inspect Google Drive Backup.');
      }
    },
  );

  app.post<{ Params: { fileId: string } }>(
    '/api/gdrive/backups/:fileId/restore',
    async (req, reply) => {
      try {
        const buffer = await gdriveService.downloadBackup(req.params.fileId);
        const validated = validateBackupBuffer(buffer);
        const safetySnapshot = saveSafetySnapshot(repo);
        const collection = repo.replaceCollection(validated.collection);
        return {
          collection,
          counts: validated.counts,
          safetySnapshot,
        };
      } catch (err) {
        return handleDriveError(reply, err, 'Failed to restore Google Drive Backup.');
      }
    },
  );

  // Metadata Sources
  app.get('/api/metadata/providers', async () => {
    return { providers: metadataService.getProviderStatuses() };
  });

  app.get<{ Querystring: { query?: string; mediaType?: string } }>(
    '/api/metadata/search',
    async (req, reply) => {
      const rawType = req.query.mediaType;
      if (!rawType || !VALID_MEDIA_TYPES.has(rawType as MediaType)) {
        return reply.code(400).send({
          error: 'Valid mediaType query parameter is required (movie, tv, book, game, music)',
        });
      }
      const query = req.query.query ?? '';
      return metadataService.search(query, rawType as MediaType);
    },
  );

  // Local Importers
  app.post<{ Body: { path?: string } }>('/api/import/calibre', async (req, reply) => {
    const inputPath = req.body?.path;
    if (typeof inputPath !== 'string' || !inputPath.trim()) {
      return reply
        .code(400)
        .send({ error: 'A Calibre library folder or metadata.db path is required.' });
    }
    try {
      const candidates = importCalibreLibrary(inputPath);
      return { candidates };
    } catch (err) {
      if (err instanceof ImporterError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      const msg = err instanceof Error ? err.message : 'Failed to read Calibre library.';
      return reply.code(400).send({ error: msg });
    }
  });

  app.post<{ Body: { path?: string } }>('/api/import/mp3', async (req, reply) => {
    const folderPath = req.body?.path;
    if (typeof folderPath !== 'string' || !folderPath.trim()) {
      return reply.code(400).send({ error: 'An MP3 folder path is required.' });
    }
    try {
      const candidates = await importMp3Folder(folderPath);
      return { candidates };
    } catch (err) {
      if (err instanceof ImporterError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      const msg = err instanceof Error ? err.message : 'Failed to scan MP3 folder.';
      return reply.code(400).send({ error: msg });
    }
  });

  return app;
}
