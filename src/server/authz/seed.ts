import type { Db } from "./authorize"
import {
  ALL_PERMISSION_CODES,
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_DESCRIPTIONS,
} from "./permissions"

/**
 * Inserts the permission catalog and the default role mappings.
 *
 * Idempotent: permissions are upserted by code and mappings use ON CONFLICT DO
 * NOTHING, so re-running never duplicates rows. It only ever adds: mappings a
 * super admin added are left alone, but a default mapping they revoked is
 * granted again the next time the seed runs.
 */
export async function seedPermissions(client: Db) {
  const codes = [...ALL_PERMISSION_CODES]
  const descriptions = codes.map((code) => PERMISSION_DESCRIPTIONS[code])

  // Insert what is missing, then rewrite only descriptions that changed. A single
  // ON CONFLICT DO UPDATE would lock and rewrite every row on every run, making
  // concurrent seeders (and tests) queue behind each other for nothing.
  await client.$executeRaw`
    INSERT INTO permissions (code, description, updated_at)
    SELECT code, description, now()
    FROM unnest(${codes}::text[], ${descriptions}::text[]) AS t(code, description)
    ON CONFLICT (code) DO NOTHING
  `
  await client.$executeRaw`
    UPDATE permissions AS p
    SET description = t.description, updated_at = now()
    FROM unnest(${codes}::text[], ${descriptions}::text[]) AS t(code, description)
    WHERE p.code = t.code AND p.description IS DISTINCT FROM t.description
  `

  const pairs = Object.entries(DEFAULT_ROLE_PERMISSIONS).flatMap(([role, perms]) =>
    perms.map((code) => ({ role, code }))
  )

  await client.$executeRaw`
    INSERT INTO role_permissions (role, permission_id)
    SELECT t.role::"Role", p.id
    FROM unnest(${pairs.map((p) => p.role)}::text[], ${pairs.map((p) => p.code)}::text[]) AS t(role, code)
    JOIN permissions p ON p.code = t.code
    ON CONFLICT (role, permission_id) DO NOTHING
  `

  return { permissions: codes.length, mappings: pairs.length }
}
