import { NextResponse } from 'next/server';
import { resolvePublicOrigin } from '@/lib/public-origin';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  const origin = resolvePublicOrigin(request.url);
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'Nexora Cloud API',
      version: '1.0.0',
      description: 'Private project identity and cloud control-plane API for Razzaq Ventures. Stateful routes require a provisioned PostgreSQL database.',
    },
    servers: [{ url: `${origin}/api/v1`, description: 'Current deployment origin, resolved dynamically at runtime.' }],
    tags: [{ name: 'System' }, { name: 'Projects' }, { name: 'Administration' }, { name: 'Metrics' }, { name: 'Storage' }, { name: 'Members' }],
    paths: {
      '/health': {
        get: {
          tags: ['System'], summary: 'Check API, database, and schema readiness', operationId: 'getHealth',
          responses: {
            '200': { description: 'Database connected and schema ready', content: { 'application/json': { schema: { $ref: '#/components/schemas/HealthResponse' } } } },
            '503': { description: 'Database missing, unavailable, or schema migration required', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/meta': {
        get: {
          tags: ['System'], summary: 'Resolve this deployment origin and documentation URLs', operationId: 'getMetadata',
          responses: { '200': { description: 'Runtime metadata and current API URLs', content: { 'application/json': { schema: { $ref: '#/components/schemas/MetadataResponse' } } } } },
        },
      },
      '/me': {
        get: {
          tags: ['Projects'], summary: 'Verify the calling project API key', operationId: 'getCurrentProject', security: [{ bearerAuth: [] }],
          responses: {
            '200': { description: 'Project identity and granted scopes', content: { 'application/json': { schema: { $ref: '#/components/schemas/ProjectIdentityResponse' } } } },
            '401': { description: 'Missing or invalid project API key', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            '503': { description: 'Project registry database unavailable', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/library/auth/register': { post: { tags: ['Members'], summary: 'Register a Library member', operationId: 'registerLibraryMember', security: [{ libraryIntegrationKey: [] }], responses: { '201': { description: 'Member created; opaque session token returned to the trusted Library BFF' }, '400': { description: 'Invalid registration data' }, '403': { description: 'Public registration disabled' }, '409': { description: 'Username or WhatsApp already registered' }, '429': { description: 'Rate limited' }, '503': { description: 'Database or OTP provider unavailable' } } } },
      '/library/auth/login': { post: { tags: ['Members'], summary: 'Authenticate a Library member', operationId: 'loginLibraryMember', security: [{ libraryIntegrationKey: [] }], responses: { '200': { description: 'Member session token returned to trusted BFF' }, '401': { description: 'Invalid credentials' }, '429': { description: 'Rate limited' } } } },
      '/library/auth/me': { get: { tags: ['Members'], summary: 'Resolve current Library member session', operationId: 'getLibraryMember', security: [{ libraryIntegrationKey: [] }, { bearerAuth: [] }], responses: { '200': { description: 'Member profile' }, '401': { description: 'Invalid or expired session' } } } },
      '/library/auth/otp/request': { post: { tags: ['Members'], summary: 'Send WhatsApp verification code', operationId: 'requestLibraryOtp', security: [{ libraryIntegrationKey: [] }, { bearerAuth: [] }], responses: { '200': { description: 'OTP accepted by delivery webhook' }, '429': { description: 'Rate limited' }, '503': { description: 'OTP webhook unavailable' } } } },
      '/library/auth/otp/verify': { post: { tags: ['Members'], summary: 'Verify WhatsApp OTP', operationId: 'verifyLibraryOtp', security: [{ libraryIntegrationKey: [] }, { bearerAuth: [] }], responses: { '200': { description: 'WhatsApp verified' }, '400': { description: 'Invalid or expired OTP' } } } },
      '/admin/projects': {
        post: {
          tags: ['Administration'], summary: 'Register a project (admin only; idempotent by slug)', operationId: 'registerProject', security: [{ adminToken: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RegisterProjectRequest' } } } },
          responses: {
            '201': { description: 'Project created. The API key is returned once.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ProjectCreatedResponse' } } } },
            '200': { description: 'Project already exists. No new API key was issued.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ProjectExistingResponse' } } } },
            '400': { description: 'Invalid request body', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            '401': { description: 'Admin authentication failed', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            '503': { description: 'Persistent PostgreSQL database not configured or unavailable', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
    },
      '/metrics/ingest': {
        post: {
          tags: ['Metrics'], summary: 'Ingest normalized database telemetry from a project agent', operationId: 'ingestDatabaseMetrics', security: [{ bearerAuth: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/MetricsIngestRequest' } } } },
          responses: { '200': { description: 'Metrics accepted' }, '400': { description: 'Invalid metrics payload' }, '401': { description: 'Invalid project API key' }, '403': { description: 'Missing metrics:write scope' }, '503': { description: 'Metrics database unavailable' } },
        },
      },
      '/metrics/summary': {
        get: {
          tags: ['Metrics'], summary: 'Get aggregate database, size, file and top-three metrics', operationId: 'getMetricsSummary',
          responses: { '200': { description: 'Aggregate telemetry summary' }, '404': { description: 'Disabled unless explicitly enabled behind private access' }, '503': { description: 'Persistent database unavailable' } },
        },
      },
      '/storage/objects': {
        post: {
          tags: ['Storage'], summary: 'Register file metadata for inventory metrics (does not upload bytes)', operationId: 'registerStorageObject', security: [{ bearerAuth: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/StorageObjectRequest' } } } },
          responses: { '201': { description: 'File metadata registered' }, '400': { description: 'Invalid object metadata' }, '401': { description: 'Invalid project API key' }, '403': { description: 'Missing storage:write scope' } },
        },
      },
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'Nexora project API key' },
        adminToken: { type: 'apiKey', in: 'header', name: 'x-nexora-admin-token' },
        libraryIntegrationKey: { type: 'apiKey', in: 'header', name: 'x-nexora-library-key' },
      },
      schemas: {
        MetricsIngestRequest: { type: 'object', required: ['databases'], properties: { agent: { type: 'string' }, databases: { type: 'array', maxItems: 100, items: { type: 'object', required: ['sourceKey','databaseName','sizeBytes'], properties: { sourceKey: { type: 'string' }, databaseName: { type: 'string' }, engine: { type: 'string', enum: ['postgresql','mysql','mariadb','mongodb','sqlite','redis','other'] }, provider: { type: 'string' }, location: { type: 'string' }, sizeBytes: { type: 'integer', minimum: 0 }, openConnections: { type: 'integer', minimum: 0 }, totalConnections: { type: 'integer', minimum: 0 } } } } } },
        StorageObjectRequest: { type: 'object', required: ['objectKey','objectName','sizeBytes'], properties: { objectKey: { type: 'string' }, objectName: { type: 'string' }, contentType: { type: 'string' }, sizeBytes: { type: 'integer', minimum: 0 }, storageProvider: { type: 'string' }, storageLocation: { type: 'string' }, checksumSha256: { type: 'string' } } },
        ErrorResponse: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } }, required: ['error'] },
        Project: {
          type: 'object', properties: {
            id: { type: 'string', format: 'uuid' }, slug: { type: 'string' }, name: { type: 'string' },
            description: { type: 'string' }, environment: { type: 'string', enum: ['development', 'staging', 'production'] },
            status: { type: 'string', enum: ['registered', 'provisioning', 'running', 'paused', 'failed'] }, created_at: { type: 'string', format: 'date-time' },
          }, required: ['id', 'slug', 'name', 'description', 'environment', 'status', 'created_at'],
        },
        RegisterProjectRequest: {
          type: 'object', additionalProperties: false,
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 80 },
            slug: { type: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', maxLength: 48 },
            description: { type: 'string', maxLength: 300, default: '' },
            environment: { type: 'string', enum: ['development', 'staging', 'production'], default: 'production' },
          }, required: ['name', 'slug'],
        },
        ProjectCreatedResponse: { type: 'object', properties: { project: { $ref: '#/components/schemas/Project' }, apiKey: { type: 'string', description: 'Shown only on creation; store securely.' }, existing: { const: false }, warning: { type: 'string' } }, required: ['project', 'apiKey', 'existing'] },
        ProjectExistingResponse: { type: 'object', properties: { project: { $ref: '#/components/schemas/Project' }, existing: { const: true }, apiKey: { type: 'null' }, message: { type: 'string' } }, required: ['project', 'existing', 'apiKey'] },
        ProjectIdentityResponse: { type: 'object', properties: { project: { $ref: '#/components/schemas/Project' }, scopes: { type: 'array', items: { type: 'string' } } }, required: ['project', 'scopes'] },
        HealthResponse: { type: 'object', properties: { ok: { type: 'boolean' }, service: { type: 'string' }, database: { type: 'string' }, schema: { type: 'string' }, mode: { type: 'string' }, version: { type: 'string' } }, required: ['ok', 'service', 'database', 'schema', 'version'] },
        MetadataResponse: { type: 'object', properties: { service: { type: 'string' }, version: { type: 'string' }, mode: { type: 'string' }, origin: { type: 'string', format: 'uri' }, apiBaseUrl: { type: 'string', format: 'uri' }, docsUrl: { type: 'string', format: 'uri' }, openApiUrl: { type: 'string', format: 'uri' }, canonicalDomainConfigured: { type: 'boolean' }, deploymentHostnameConfigured: { type: 'boolean' } }, required: ['service', 'version', 'mode', 'origin', 'apiBaseUrl', 'docsUrl', 'openApiUrl'] },
      },
    },
  };
  return NextResponse.json(spec, { headers: { 'Cache-Control': 'no-store' } });
}
