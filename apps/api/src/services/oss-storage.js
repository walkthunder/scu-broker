import Credential from '@alicloud/credentials';
import OSS from 'ali-oss';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { config } from '../config/index.js';
import { AppError } from '../utils/errors.js';

let clientPromise;

async function getEcsCredentials(credentialClient) {
  try {
    return await credentialClient.getCredential();
  } catch {
    throw new AppError(
      '无法从 ECS 获取 RAM 角色凭证，请确认实例已绑定 RAM 角色并拥有 OSS 权限',
      503,
      'OSS_ROLE_CREDENTIALS_UNAVAILABLE',
    );
  }
}

async function createClient() {
  const clientConfig = {
    region: config.oss.region,
    bucket: config.oss.bucket,
    secure: true,
    authorizationV4: true,
  };

  if (config.oss.credentialMode === 'ecs_ram_role') {
    const credentialClient = new Credential.default(new Credential.Config({
      type: 'ecs_ram_role',
      ...(config.oss.ecsRoleName ? { roleName: config.oss.ecsRoleName } : {}),
    }));
    const credentials = await getEcsCredentials(credentialClient);
    return new OSS({
      ...clientConfig,
      accessKeyId: credentials.accessKeyId,
      accessKeySecret: credentials.accessKeySecret,
      stsToken: credentials.securityToken,
      refreshSTSTokenInterval: 0,
      refreshSTSToken: async () => {
        const refreshedCredentials = await getEcsCredentials(credentialClient);
        return {
          accessKeyId: refreshedCredentials.accessKeyId,
          accessKeySecret: refreshedCredentials.accessKeySecret,
          stsToken: refreshedCredentials.securityToken,
        };
      },
    });
  }

  if (config.oss.credentialMode !== 'static') {
    throw new AppError('OSS_CREDENTIAL_MODE 仅支持 static 或 ecs_ram_role', 503, 'OSS_NOT_CONFIGURED');
  }
  if (!config.oss.accessKeyId || !config.oss.accessKeySecret) {
    throw new AppError(
      'OSS 上传服务未配置，请检查 OSS_ACCESS_KEY_ID 和 OSS_ACCESS_KEY_SECRET',
      503,
      'OSS_NOT_CONFIGURED',
    );
  }
  return new OSS({
    ...clientConfig,
    accessKeyId: config.oss.accessKeyId,
    accessKeySecret: config.oss.accessKeySecret,
  });
}

function getClient() {
  if (!clientPromise) {
    clientPromise = createClient().catch((error) => {
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}

function safeFileName(originalName) {
  const basename = originalFileName(originalName);
  const safe = basename
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(-160);
  return safe || 'file';
}

function originalFileName(originalName) {
  return path.posix.basename(String(originalName || '').replaceAll('\\', '/')) || 'file';
}

export function isOssObjectKey(objectKey) {
  return /^(dev|prod)\/[a-z0-9-]+\//i.test(String(objectKey || ''));
}

export async function uploadObject(file, category) {
  if (!file?.buffer || !Buffer.isBuffer(file.buffer)) {
    throw new AppError('上传文件内容为空');
  }
  if (!/^[a-z0-9-]+$/i.test(category || '')) {
    throw new AppError('文件分类无效');
  }

  const environmentFolder = ['dev', 'prod'].includes(config.oss.uploadPrefix)
    ? config.oss.uploadPrefix
    : config.nodeEnv === 'production' ? 'prod' : 'dev';
  const objectKey = `${environmentFolder}/${category}/${randomUUID()}-${safeFileName(file.originalname)}`;
  try {
    const client = await getClient();
    await client.put(objectKey, file.buffer, {
      headers: {
        'Content-Type': file.mimetype || 'application/octet-stream',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(originalFileName(file.originalname))}`,
      },
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('文件上传失败，请稍后重试', 502, 'OSS_UPLOAD_FAILED');
  }
  return objectKey;
}

export async function getObjectStream(objectKey) {
  if (!isOssObjectKey(objectKey)) {
    throw new AppError('文件不存在', 404, 'FILE_NOT_FOUND');
  }
  try {
    const client = await getClient();
    return await client.getStream(objectKey);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error?.code === 'NoSuchKey' || error?.status === 404) {
      throw new AppError('文件不存在', 404, 'FILE_NOT_FOUND');
    }
    throw new AppError('文件读取失败，请稍后重试', 502, 'OSS_READ_FAILED');
  }
}

export async function deleteObject(objectKey) {
  if (!isOssObjectKey(objectKey)) return;
  const client = await getClient();
  await client.delete(objectKey);
}
