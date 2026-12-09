# LocalStack for Project Files

Project document uploads use the existing `/upload` endpoint. With LocalStack enabled, the backend sends those files to local S3 instead of AWS. The bucket is created automatically on the first upload.

## Requirements

- Docker Desktop with Docker Compose
- A LocalStack account and auth token. Current LocalStack images require an auth token. Create the token in the LocalStack web application and keep it out of source control; do not send it in chat.
- No AWS account or real AWS credentials are needed for local S3.

## Start LocalStack

In PowerShell, set the token in the same terminal that will start Compose:

```powershell
$env:LOCALSTACK_AUTH_TOKEN = 'your-localstack-token'
docker compose -f docker-compose.localstack.yml up -d
```

The service listens only on `127.0.0.1:4566` and persists S3 data in the `localstack-data` Docker volume. `docker compose -f docker-compose.localstack.yml down` stops it without deleting stored files. Use `down -v` only when intentionally clearing the local S3 data.

## Start the Backend in LocalStack Mode

In a second PowerShell terminal:

```powershell
$env:LOCALSTACK_ENABLED = 'true'
$env:LOCALSTACK_ENDPOINT = 'http://127.0.0.1:4566'
$env:LOCALSTACK_REGION = 'us-east-1'
$env:LOCALSTACK_S3_BUCKET = 'dg-resource-project-files'
$env:LOCALSTACK_WFH_S3_BUCKET = 'dg-resource-wfh-files'
npm run start:dev
```

When LocalStack mode is enabled, the backend uses dummy `test` credentials by default and path-style S3 requests. The existing AWS settings in `.env` are not used by the local S3 client. With `LOCALSTACK_ENABLED` unset or set to anything other than `true`, the backend continues to use the configured AWS S3 buckets and credentials.

Upload a project document through the project create/update screen to verify storage. `/upload` returns the object key used in the project record.