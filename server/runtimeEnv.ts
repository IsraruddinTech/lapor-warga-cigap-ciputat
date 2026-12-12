/**
 * CiGap — Separated Deployment Environment Detection & Runtime Security Hardening
 *
 * Strictly separates TWO distinct concerns:
 *  1. Deployment environment label (`resolveDeploymentEnvironment`):
 *     Uses VERCEL_ENV as the authoritative source on Vercel ('production' | 'preview' | 'development'),
 *     fails closed to 'unknown' on Vercel if VERCEL_ENV is missing/unrecognized,
 *     and falls back to NODE_ENV only on non-Vercel runtimes.
 *     NEVER derives deployment environment from hostname or git branch name.
 *
 *  2. Runtime security hardening (`isHardenedCloudRuntime`):
 *     Protects BOTH Vercel Production AND Vercel Preview (as well as any NODE_ENV=production runtime)
 *     by keeping dev/mock OTP, OTP simulation endpoints, and sample reset endpoints strictly blocked.
 */

export type DeploymentEnvironment = 'production' | 'preview' | 'development' | 'unknown';

export interface DeploymentEnvironmentDetails {
  environment: DeploymentEnvironment;
  isVercel: boolean;
  isHardenedCloudRuntime: boolean;
  vercelEnv: string | null;
  nodeEnv: string | null;
  gitBranch: string | null;
}

export function isVercelRuntime(env: Record<string, string | undefined> = process.env): boolean {
  const raw = (env.VERCEL || '').trim().toLowerCase();
  return Boolean(raw && raw !== '0' && raw !== 'false');
}

/**
 * Resolves the authoritative deployment environment label.
 *
 * Rules:
 * 1. VERCEL_ENV === 'production'  -> 'production'
 * 2. VERCEL_ENV === 'preview'     -> 'preview'
 * 3. VERCEL_ENV === 'development' -> 'development'
 * 4. On Vercel (VERCEL truthy) with empty/unrecognized VERCEL_ENV -> 'unknown' (fail-closed)
 * 5. Off Vercel with empty VERCEL_ENV -> NODE_ENV === 'production' ? 'production' : 'development'
 */
export function resolveDeploymentEnvironment(
  env: Record<string, string | undefined> = process.env
): DeploymentEnvironment {
  const rawVercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
  const onVercel = isVercelRuntime(env);

  if (rawVercelEnv === 'production') return 'production';
  if (rawVercelEnv === 'preview') return 'preview';
  if (rawVercelEnv === 'development') return 'development';

  if (onVercel) {
    return 'unknown';
  }

  if (rawVercelEnv !== '') {
    return 'unknown';
  }

  const rawNodeEnv = (env.NODE_ENV || '').trim().toLowerCase();
  return rawNodeEnv === 'production' ? 'production' : 'development';
}

/**
 * Security hardening check — intentionally independent from deployment environment label.
 * Remains TRUE on Vercel Preview, Vercel Production, any Vercel cloud deployment, and NODE_ENV=production.
 */
export function isHardenedCloudRuntime(
  env: Record<string, string | undefined> = process.env
): boolean {
  const rawNodeEnv = (env.NODE_ENV || '').trim().toLowerCase();
  return rawNodeEnv === 'production' || isVercelRuntime(env);
}

/**
 * Safe, non-secret environment transparency details for Production Preflight Checker.
 */
export function getDeploymentEnvironmentDetails(
  env: Record<string, string | undefined> = process.env
): DeploymentEnvironmentDetails {
  const onVercel = isVercelRuntime(env);
  const environment = resolveDeploymentEnvironment(env);
  const vercelEnv = (env.VERCEL_ENV || '').trim() || null;
  const nodeEnv = (env.NODE_ENV || '').trim() || null;
  const gitBranch = (env.VERCEL_GIT_COMMIT_REF || '').trim() || null;

  return {
    environment,
    isVercel: onVercel,
    isHardenedCloudRuntime: isHardenedCloudRuntime(env),
    vercelEnv,
    nodeEnv,
    gitBranch,
  };
}
