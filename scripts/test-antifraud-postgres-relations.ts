#!/usr/bin/env tsx
/**
 * CiGap — PostgreSQL Report Relations & Smart Duplicate Integration Test Suite
 *
 * 100% isolated transactional PostgreSQL simulator (ZERO connections to Neon Staging/Production):
 *  1. Reading report_relations in loadSnapshotFromPostgres() (authoritative over stale laporan counts)
 *  2. Creating pending relations (mark_related -> related_pending)
 *  3. Confirming supporting reports (confirmed_supporting) & accurate supporting_report_count
 *  4. Rejecting reverse conflicts, >1 primary per supporting report, and multi-hop cycles (409)
 *  5. Unlinking relations -> persists 'unlinked', leaves zero stale active relations, decrements count
 *  6. Re-creating previously unlinked relations (both same direction & swapped direction)
 *  7. Transaction rollback consistency when a DB write fails mid-transaction
 *  8. Atomic audit event persistence (target_type='relation') with zero PII/OTP/token leaks
 *  9. Auto-detaching active relations when a linked report transitions to 'ditolak'
 * 10. Serializer compatibility (serializePublicReport, serializeTrackingReport, serializeStaffReport)
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import {
  CIGAP_PG_MUTATION_ADVISORY_LOCK_KEY,
  loadSnapshotFromPostgres,
  setPostgresPoolOverrideForTesting,
  syncSnapshotToPostgresTx,
  withPgLockedMutationTransaction,
  type PgDatabaseSnapshot,
  type PgReportRelationRow,
} from '../server/postgresRepo.ts';
import {
  hydrateReportsWithPgRelations,
  validateConfirmSupportingGraph,
} from '../server/reportRelations.ts';
import {
  serializePublicReport,
  serializeStaffReport,
  serializeTrackingReport,
} from '../server/reportSerializers.ts';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`[PASS] ${name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    results.push({ name, passed: false, error: msg });
    console.error(`[FAIL] ${name}\n       ${msg}`);
  }
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

const VALID_RELATION_STATUSES = new Set([
  'related_pending',
  'confirmed_supporting',
  'not_duplicate',
  'unlinked',
]);

interface InMemoryPgTables {
  staff_users: Map<string, Record<string, unknown>>;
  staff_sessions: Map<string, Record<string, unknown>>;
  warga_pelapor: Map<string, Record<string, unknown>>;
  laporan: Map<string, Record<string, unknown>>;
  laporan_foto: Map<string, Record<string, unknown>>;
  laporan_timeline: Map<string, Record<string, unknown>>;
  report_relations: Map<string, PgReportRelationRow & { created_at: Date; updated_at: Date }>;
  report_supports: Map<string, Record<string, unknown>>;
  notifications: Map<string, Record<string, unknown>>;
  audit_logs: Map<string, Record<string, unknown>>;
  idempotency_records: Map<string, Record<string, unknown>>;
  otp_challenges: Map<string, Record<string, unknown>>;
  ticket_sequences: Map<string, { entity_type: string; year: number; last_seq: number }>;
  system_settings: Map<number, Record<string, unknown>>;
  media_objects: Map<string, Record<string, unknown>>;
  webhook_events: Map<string, Record<string, unknown>>;
}

function cloneTables(src: InMemoryPgTables): InMemoryPgTables {
  return {
    staff_users: structuredClone(src.staff_users),
    staff_sessions: structuredClone(src.staff_sessions),
    warga_pelapor: structuredClone(src.warga_pelapor),
    laporan: structuredClone(src.laporan),
    laporan_foto: structuredClone(src.laporan_foto),
    laporan_timeline: structuredClone(src.laporan_timeline),
    report_relations: structuredClone(src.report_relations),
    report_supports: structuredClone(src.report_supports),
    notifications: structuredClone(src.notifications),
    audit_logs: structuredClone(src.audit_logs),
    idempotency_records: structuredClone(src.idempotency_records),
    otp_challenges: structuredClone(src.otp_challenges),
    ticket_sequences: structuredClone(src.ticket_sequences),
    system_settings: structuredClone(src.system_settings),
    media_objects: structuredClone(src.media_objects),
    webhook_events: structuredClone(src.webhook_events),
  };
}

/**
 * Full transactional in-memory PostgreSQL SQL simulator enforcing:
 * - BEGIN / COMMIT / ROLLBACK isolation snapshots
 * - pg_advisory_xact_lock serialization
 * - Migration 004 CHECK constraints & UNIQUE (primary_report_id, related_report_id)
 * - ON DELETE CASCADE / ON DELETE SET NULL semantics
 * - PostgreSQL recompute SQL (`UPDATE laporan l SET supporting_report_count = ..., primary_report_id = ...`)
 * - Failure injection hook for rollback verification
 */
function createRelationalPgSimulator() {
  let committed: InMemoryPgTables = {
    staff_users: new Map(),
    staff_sessions: new Map(),
    warga_pelapor: new Map(),
    laporan: new Map(),
    laporan_foto: new Map(),
    laporan_timeline: new Map(),
    report_relations: new Map(),
    report_supports: new Map(),
    notifications: new Map(),
    audit_logs: new Map(),
    idempotency_records: new Map(),
    otp_challenges: new Map(),
    ticket_sequences: new Map(),
    system_settings: new Map([
      [
        1,
        {
          id: 1,
          service_area_name: 'Kecamatan Ciputat, Kota Tangerang Selatan',
          auto_quarantine_threshold: 40,
          default_sla_days: 3,
          allow_anonymous_contact: true,
          updated_at: new Date(),
          updated_by: 'Sistem CiGap',
        },
      ],
    ]),
    media_objects: new Map(),
    webhook_events: new Map(),
  };

  let advisoryHeld = false;
  const waiters: Array<() => void> = [];
  let injectFaultOnSqlSubstring: string | null = null;
  let clockCounter = 1_700_000_000_000;
  const nextNow = () => {
    clockCounter += 1000;
    return new Date(clockCounter);
  };

  const acquireLock = async () => {
    if (!advisoryHeld) {
      advisoryHeld = true;
      return;
    }
    await new Promise<void>((resolve) => waiters.push(resolve));
    advisoryHeld = true;
  };
  const releaseLock = () => {
    if (!advisoryHeld) return;
    advisoryHeld = false;
    const next = waiters.shift();
    if (next) next();
  };

  const executeSqlOnState = async (
    state: InMemoryPgTables,
    rawSql: string,
    params: unknown[],
    txState: { holdsLock: boolean; inTx: boolean }
  ): Promise<{ rows: unknown[]; rowCount: number }> => {
    const sql = rawSql.replace(/\s+/g, ' ').trim();

    if (injectFaultOnSqlSubstring && sql.includes(injectFaultOnSqlSubstring)) {
      const pattern = injectFaultOnSqlSubstring;
      injectFaultOnSqlSubstring = null;
      throw new Error(`SIMULATED_PG_FAILURE_ON_${pattern}`);
    }

    if (sql.startsWith('SELECT pg_advisory_xact_lock')) {
      assert.equal(params[0], CIGAP_PG_MUTATION_ADVISORY_LOCK_KEY);
      await acquireLock();
      txState.holdsLock = true;
      return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
    }

    // Read queries
    if (sql.startsWith('SELECT * FROM staff_users')) {
      return { rows: Array.from(state.staff_users.values()), rowCount: state.staff_users.size };
    }
    if (sql.startsWith('SELECT * FROM warga_pelapor')) {
      return { rows: Array.from(state.warga_pelapor.values()), rowCount: state.warga_pelapor.size };
    }
    if (sql.startsWith('SELECT * FROM laporan ORDER BY')) {
      const rows = Array.from(state.laporan.values()).sort(
        (a, b) => new Date(String(b.created_at)).getTime() - new Date(String(a.created_at)).getTime()
      );
      return { rows, rowCount: rows.length };
    }
    if (sql.startsWith('SELECT * FROM laporan_foto')) {
      return { rows: Array.from(state.laporan_foto.values()), rowCount: state.laporan_foto.size };
    }
    if (sql.startsWith('SELECT * FROM laporan_timeline')) {
      return {
        rows: Array.from(state.laporan_timeline.values()),
        rowCount: state.laporan_timeline.size,
      };
    }
    if (sql.includes('FROM report_relations')) {
      const rows = Array.from(state.report_relations.values()).sort(
        (a, b) => a.updated_at.getTime() - b.updated_at.getTime()
      );
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('FROM report_supports')) {
      return {
        rows: Array.from(state.report_supports.values()),
        rowCount: state.report_supports.size,
      };
    }
    if (sql.startsWith('SELECT * FROM notifications')) {
      const rows = Array.from(state.notifications.values()).reverse();
      return { rows, rowCount: rows.length };
    }
    if (sql.startsWith('SELECT * FROM audit_logs')) {
      const rows = Array.from(state.audit_logs.values()).sort(
        (a, b) => new Date(String(b.created_at)).getTime() - new Date(String(a.created_at)).getTime()
      );
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('FROM idempotency_records')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('FROM otp_challenges')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('FROM ticket_sequences')) {
      return {
        rows: Array.from(state.ticket_sequences.values()),
        rowCount: state.ticket_sequences.size,
      };
    }
    if (sql.startsWith('SELECT * FROM system_settings')) {
      const row = state.system_settings.get(1);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.startsWith('SELECT * FROM media_objects')) {
      return { rows: Array.from(state.media_objects.values()), rowCount: state.media_objects.size };
    }
    if (sql.includes('FROM webhook_events')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('FROM staff_sessions WHERE session_id_hash = $1')) {
      const row = state.staff_sessions.get(String(params[0]));
      if (!row || row.revoked_at) return { rows: [], rowCount: 0 };
      return { rows: [row], rowCount: 1 };
    }

    // Staff session writes
    if (sql.startsWith('INSERT INTO staff_sessions')) {
      state.staff_sessions.set(String(params[0]), {
        session_id_hash: params[0],
        csrf_token_hash: params[1],
        staff_id: params[2],
        actor_staff_key: params[3],
        username: params[4],
        full_name: params[5],
        actor_role: params[6],
        department: params[7],
        is_pin_session: params[8],
        created_at: params[9],
        expires_at: params[10],
        revoked_at: null,
      });
      return { rows: [], rowCount: 1 };
    }

    // Sequences
    if (sql.startsWith('INSERT INTO ticket_sequences') && sql.includes('RETURNING last_seq')) {
      const entityType = String(params[0]);
      const year = Number(params[1]);
      const floor = Number(params[2] || 0);
      const key = `${entityType}:${year}`;
      const prev = state.ticket_sequences.get(key)?.last_seq ?? 0;
      const nextVal = Math.max(prev, floor) + 1;
      state.ticket_sequences.set(key, { entity_type: entityType, year, last_seq: nextVal });
      return { rows: [{ last_seq: nextVal }], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO ticket_sequences')) {
      const entityType = String(params[0]);
      const year = Number(params[1]);
      const seq = Number(params[2] || 0);
      const key = `${entityType}:${year}`;
      const prev = state.ticket_sequences.get(key)?.last_seq ?? 0;
      state.ticket_sequences.set(key, {
        entity_type: entityType,
        year,
        last_seq: Math.max(prev, seq),
      });
      return { rows: [], rowCount: 1 };
    }

    // Staff users
    if (sql.startsWith('INSERT INTO staff_users')) {
      state.staff_users.set(String(params[0]), {
        id: params[0],
        username: params[1],
        full_name: params[2],
        role: params[3],
        department: params[4],
        password_hash: params[5],
        is_active: params[6],
        created_at: params[7],
        updated_at: params[8],
        last_login_at: params[9],
      });
      return { rows: [], rowCount: 1 };
    }

    // Delete report (simulates ON DELETE CASCADE on report_relations + ON DELETE SET NULL on primary_report_id)
    if (sql.startsWith('DELETE FROM laporan WHERE id_tiket = $1')) {
      const delId = String(params[0]);
      state.laporan.delete(delId);
      for (const [k, rel] of state.report_relations.entries()) {
        if (rel.primary_report_id === delId || rel.related_report_id === delId) {
          state.report_relations.delete(k);
        }
      }
      for (const rep of state.laporan.values()) {
        if (rep.primary_report_id === delId) {
          rep.primary_report_id = null;
        }
      }
      return { rows: [], rowCount: 1 };
    }

    // Upsert laporan
    if (sql.startsWith('INSERT INTO laporan (')) {
      const id = String(params[0]);
      const supportingCount = Number(params[50] ?? 0);
      const primaryReportId = params[51] ? String(params[51]) : null;
      if (supportingCount < 0) {
        throw new Error('chk_laporan_supporting_report_count violated');
      }
      if (primaryReportId && primaryReportId === id) {
        throw new Error('chk_laporan_primary_report_not_self violated');
      }
      const existing = state.laporan.get(id);
      if (existing && sql.includes('ON CONFLICT (id_tiket) DO NOTHING')) {
        return { rows: [], rowCount: 0 };
      }
      state.laporan.set(id, {
        id_tiket: id,
        id_pelapor: params[1],
        judul: params[2],
        deskripsi: params[3],
        kategori: params[4],
        subkategori: params[5],
        status: params[6],
        prioritas: params[7],
        priority_updated_at: params[8],
        priority_assigned_by: params[9],
        kelurahan: params[10],
        lokasi_alamat: params[11],
        latitude: params[12],
        longitude: params[13],
        nama_pelapor_tampil: params[14],
        kontak_privat: params[15],
        is_anonim: params[16],
        identity_mode: params[17],
        reporter_contact_verification_status: params[18],
        contact_verified_at: params[19],
        whatsapp_updates_consent: params[20],
        whatsapp_updates_consent_at: params[21],
        sumber_pengiriman: params[22],
        tracking_token_hash: params[23],
        primary_photo_url: params[24],
        resolved_photo_url: params[25],
        dinas_disposisi: params[26],
        assigned_staff_id: params[27],
        assigned_staff_name: params[28],
        nama_koordinator: params[29],
        estimated_completion_text: params[30],
        estimasi_selesai: params[31],
        estimated_updated_at: params[32],
        is_terlambat: params[33],
        alasan_terlambat: params[34],
        alasan_penolakan: params[35],
        catatan_publik: params[36],
        catatan_internal: params[37],
        trust_index_score: params[38],
        verification_json: params[39] ? JSON.parse(String(params[39])) : null,
        priority_history_json: params[40] ? JSON.parse(String(params[40])) : [],
        feedback_json: params[41] ? JSON.parse(String(params[41])) : null,
        upvotes_count: params[42],
        created_at_label: params[43],
        updated_at_label: params[44],
        created_at: existing ? existing.created_at : params[45],
        updated_at: nextNow(),
        photo_validation_summary_json: params[47] ? JSON.parse(String(params[47])) : null,
        duplicate_analysis_json: params[48] ? JSON.parse(String(params[48])) : null,
        report_relation_json: params[49] ? JSON.parse(String(params[49])) : null,
        supporting_report_count: supportingCount,
        primary_report_id: primaryReportId,
      });
      return { rows: [], rowCount: 1 };
    }

    // Recompute laporan supporting_report_count & primary_report_id from report_relations
    if (sql.startsWith('UPDATE laporan l SET supporting_report_count = COALESCE(rel_counts.cnt, 0)')) {
      const countsByPrimary = new Map<string, number>();
      const primaryByRelated = new Map<string, { primaryId: string; ts: number }>();
      for (const rel of state.report_relations.values()) {
        if (rel.relation_status !== 'confirmed_supporting') continue;
        countsByPrimary.set(
          rel.primary_report_id,
          (countsByPrimary.get(rel.primary_report_id) || 0) + 1
        );
        const prev = primaryByRelated.get(rel.related_report_id);
        const ts = rel.updated_at.getTime();
        if (!prev || ts >= prev.ts) {
          primaryByRelated.set(rel.related_report_id, {
            primaryId: rel.primary_report_id,
            ts,
          });
        }
      }
      for (const rep of state.laporan.values()) {
        const id = String(rep.id_tiket);
        const nextCount = countsByPrimary.get(id) ?? 0;
        const nextPrimary = primaryByRelated.get(id)?.primaryId ?? null;
        if (rep.supporting_report_count !== nextCount || rep.primary_report_id !== nextPrimary) {
          rep.supporting_report_count = nextCount;
          rep.primary_report_id = nextPrimary;
          rep.updated_at = nextNow();
        }
      }
      return { rows: [], rowCount: 1 };
    }

    // Upsert report_relations enforcing Migration 004 constraints
    if (sql.startsWith('INSERT INTO report_relations')) {
      const id = String(params[0]);
      const primaryId = String(params[1]);
      const relatedId = String(params[2]);
      const status = String(params[3]) as PgReportRelationRow['relation_status'];
      const updatedBy = String(params[4]);
      const reason = params[5] !== undefined && params[5] !== null ? String(params[5]) : null;

      if (!primaryId || !relatedId) {
        throw new Error('NOT NULL constraint violated on report_relations');
      }
      if (primaryId === relatedId) {
        throw new Error('chk_report_relations_no_self violated');
      }
      if (!VALID_RELATION_STATUSES.has(status)) {
        throw new Error(`chk_report_relations_status violated: ${status}`);
      }
      if (!state.laporan.has(primaryId) || !state.laporan.has(relatedId)) {
        throw new Error('FK report_relations -> laporan violated');
      }

      const pairKey = `${primaryId}->${relatedId}`;
      const existing = state.report_relations.get(pairKey);
      const now = nextNow();
      if (existing) {
        if (sql.includes('DO NOTHING')) {
          return { rows: [], rowCount: 0 };
        }
        state.report_relations.set(pairKey, {
          ...existing,
          relation_status: status,
          updated_by: updatedBy,
          reason,
          updated_at: now,
        });
      } else {
        state.report_relations.set(pairKey, {
          id,
          primary_report_id: primaryId,
          related_report_id: relatedId,
          relation_status: status,
          updated_by: updatedBy,
          reason,
          created_at: now,
          updated_at: now,
        });
      }
      return { rows: [], rowCount: 1 };
    }

    // Timeline / Foto / Notifications / Idempotency / Audit logs
    if (sql.startsWith('INSERT INTO laporan_foto')) {
      const id = String(params[0]);
      const isHasil = sql.includes("'hasil_penanganan'");
      state.laporan_foto.set(id, {
        id,
        id_tiket: params[1],
        jenis_foto: isHasil ? 'hasil_penanganan' : 'bukti_pelapor',
        storage_provider: params[2],
        blob_pathname: params[3],
        url: params[4],
        is_private: params[5],
        is_primary: isHasil ? false : Boolean(params[6]),
        mime_type: isHasil ? params[6] : params[7],
        size_bytes: isHasil ? params[7] : params[8],
        caption: isHasil ? (params[8] ?? null) : (params[9] ?? null),
        uploaded_at_label: isHasil ? (params[9] ?? null) : (params[10] ?? null),
        uploaded_at: nextNow(),
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO laporan_timeline')) {
      const id = String(params[0]);
      if (!state.laporan_timeline.has(id)) {
        state.laporan_timeline.set(id, {
          id,
          id_tiket: params[1],
          status: params[2],
          title: params[3],
          description: params[4],
          actor: params[5],
          photo_url: params[6],
          timestamp_label: params[7],
          created_at: params[8],
        });
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO notifications')) {
      const id = String(params[0]);
      state.notifications.set(id, {
        id,
        id_tiket: params[1],
        report_title: params[2],
        status: params[3],
        title: params[4],
        message: params[5],
        type: params[6],
        is_read: params[7],
        timestamp_label: params[8],
        created_at: params[9],
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO audit_logs')) {
      const id = String(params[0]);
      const targetType = String(params[5]);
      const allowedTargetTypes = new Set([
        'report',
        'reporter',
        'staff',
        'system',
        'session',
        'otp',
        'notification',
        'push_subscription',
        'email_delivery',
        'email_suppression',
        'media',
        'relation',
      ]);
      if (!allowedTargetTypes.has(targetType)) {
        throw new Error(`chk_audit_logs_target_type violated: ${targetType}`);
      }
      if (!state.audit_logs.has(id)) {
        state.audit_logs.set(id, {
          id,
          actor_id: params[1],
          actor_name: params[2],
          actor_role: params[3],
          action: params[4],
          target_type: targetType,
          target_id: params[6],
          details: params[7],
          reason: params[8],
          metadata_json: params[9] ? JSON.parse(String(params[9])) : null,
          ip_address: params[10],
          timestamp_label: params[11],
          created_at: params[12],
        });
      }
      return { rows: [], rowCount: 1 };
    }

    return { rows: [], rowCount: 0 };
  };

  const mockPool = {
    query: async (sql: string, params: unknown[] = []) => {
      return executeSqlOnState(committed, sql, params, { holdsLock: false, inTx: false });
    },
    connect: async (): Promise<PoolClient> => {
      const txState = { holdsLock: false, inTx: false };
      let txTables: InMemoryPgTables | null = null;

      const client = {
        query: async (sql: string, params: unknown[] = []) => {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized === 'BEGIN') {
            txState.inTx = true;
            txTables = cloneTables(committed);
            return { rows: [], rowCount: 0 };
          }
          if (normalized === 'COMMIT') {
            if (txTables) {
              committed = txTables;
            }
            txTables = null;
            txState.inTx = false;
            if (txState.holdsLock) {
              txState.holdsLock = false;
              releaseLock();
            }
            return { rows: [], rowCount: 0 };
          }
          if (normalized === 'ROLLBACK') {
            txTables = null;
            txState.inTx = false;
            if (txState.holdsLock) {
              txState.holdsLock = false;
              releaseLock();
            }
            return { rows: [], rowCount: 0 };
          }
          const activeState = txState.inTx && txTables ? txTables : committed;
          return executeSqlOnState(activeState, sql, params, txState);
        },
        release: () => {
          txTables = null;
          txState.inTx = false;
          if (txState.holdsLock) {
            txState.holdsLock = false;
            releaseLock();
          }
        },
      };

      return client as unknown as PoolClient;
    },
    end: async () => {},
  } as unknown as Pool;

  return {
    mockPool,
    getState: () => committed,
    injectNextFailureOn: (sqlSubstring: string) => {
      injectFaultOnSqlSubstring = sqlSubstring;
    },
  };
}

function makeReportRow(id: string, overrides: Record<string, unknown> = {}) {
  const now = new Date();
  return {
    id_tiket: id,
    id_pelapor: null,
    judul: `Jalan berlubang ${id}`,
    deskripsi: `Deskripsi aduan ${id}`,
    kategori: 'jalan_rusak',
    subkategori: 'Aspal Berlubang',
    status: 'diterima',
    prioritas: null,
    priority_updated_at: null,
    priority_assigned_by: null,
    priority_history_json: [],
    kelurahan: 'Ciputat',
    lokasi_alamat: 'Jl. Dewi Sartika Ciputat',
    latitude: -6.3145,
    longitude: 106.7472,
    nama_pelapor_tampil: 'Warga Anonim',
    kontak_privat: null,
    is_anonim: true,
    identity_mode: 'fully_anonymous',
    reporter_contact_verification_status: 'none',
    contact_verified_at: null,
    whatsapp_updates_consent: false,
    whatsapp_updates_consent_at: null,
    sumber_pengiriman: 'portal_warga_web',
    tracking_token_hash: 'hash-tok',
    primary_photo_url: '',
    resolved_photo_url: null,
    dinas_disposisi: null,
    assigned_staff_id: null,
    assigned_staff_name: null,
    nama_koordinator: null,
    estimated_completion_text: null,
    estimasi_selesai: null,
    estimated_updated_at: null,
    is_terlambat: false,
    alasan_terlambat: null,
    alasan_penolakan: null,
    catatan_publik: null,
    catatan_internal: null,
    verification_json: null,
    photo_validation_summary_json: null,
    duplicate_analysis_json: null,
    report_relation_json: null,
    supporting_report_count: 0,
    primary_report_id: null,
    feedback_json: null,
    upvotes_count: 1,
    created_at_label: '01/04/2026',
    updated_at_label: '01/04/2026',
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

async function main() {
  console.log('==============================================================');
  console.log('CIGAP — POSTGRESQL REPORT RELATIONS INTEGRATION TEST SUITE');
  console.log('==============================================================');

  const legacyDbPath = path.resolve(process.cwd(), 'data', 'cigap-db.json');
  const legacyDbExisted = fs.existsSync(legacyDbPath);
  const legacyDbHashBefore = legacyDbExisted ? sha256File(legacyDbPath) : null;

  // =========================================================================
  // PART 1: Direct Repository Tests (`loadSnapshotFromPostgres`, Graph & Rollback)
  // =========================================================================
  await runTest('1. loadSnapshotFromPostgres membaca report_relations secara otoritatif (mengabaikan stale laporan counts)', async () => {
    const sim = createRelationalPgSimulator();
    const state = sim.getState();

    // Intentionally corrupt/stale supporting_report_count=99 & primary_report_id='CPT-STALE' in laporan
    state.laporan.set('CPT-2026-001', makeReportRow('CPT-2026-001', { supporting_report_count: 99 }));
    state.laporan.set('CPT-2026-002', makeReportRow('CPT-2026-002', { primary_report_id: null }));
    state.laporan.set('CPT-2026-003', makeReportRow('CPT-2026-003'));
    state.laporan.set('CPT-2026-004', makeReportRow('CPT-2026-004', { primary_report_id: 'CPT-2026-001' }));
    state.laporan.set('CPT-2026-005', makeReportRow('CPT-2026-005'));
    state.laporan.set('CPT-2026-006', makeReportRow('CPT-2026-006'));

    const t1 = new Date('2026-04-01T01:00:00Z');
    const t2 = new Date('2026-04-01T02:00:00Z');
    state.report_relations.set('CPT-2026-001->CPT-2026-002', {
      id: 'rel:CPT-2026-001:CPT-2026-002',
      primary_report_id: 'CPT-2026-001',
      related_report_id: 'CPT-2026-002',
      relation_status: 'confirmed_supporting',
      updated_by: 'Verifikator Posko',
      reason: 'Satu titik berlubang',
      created_at: t1,
      updated_at: t1,
    });
    state.report_relations.set('CPT-2026-001->CPT-2026-003', {
      id: 'rel:CPT-2026-001:CPT-2026-003',
      primary_report_id: 'CPT-2026-001',
      related_report_id: 'CPT-2026-003',
      relation_status: 'confirmed_supporting',
      updated_by: 'Verifikator Posko',
      reason: 'Laporan warga kedua di lokasi sama',
      created_at: t1,
      updated_at: t1,
    });
    state.report_relations.set('CPT-2026-001->CPT-2026-004', {
      id: 'rel:CPT-2026-001:CPT-2026-004',
      primary_report_id: 'CPT-2026-001',
      related_report_id: 'CPT-2026-004',
      relation_status: 'unlinked',
      updated_by: 'Verifikator Posko',
      reason: 'Dibatalkan sebelumnya',
      created_at: t1,
      updated_at: t2,
    });
    state.report_relations.set('CPT-2026-005->CPT-2026-006', {
      id: 'rel:CPT-2026-005:CPT-2026-006',
      primary_report_id: 'CPT-2026-005',
      related_report_id: 'CPT-2026-006',
      relation_status: 'related_pending',
      updated_by: 'Verifikator Posko',
      reason: 'Sedang ditinjau',
      created_at: t2,
      updated_at: t2,
    });

    const snapshot = await loadSnapshotFromPostgres(sim.mockPool);
    const byId = new Map(snapshot.reports.map((r) => [r.id, r]));

    const r1 = byId.get('CPT-2026-001')!;
    const r2 = byId.get('CPT-2026-002')!;
    const r3 = byId.get('CPT-2026-003')!;
    const r4 = byId.get('CPT-2026-004')!;
    const r5 = byId.get('CPT-2026-005')!;
    const r6 = byId.get('CPT-2026-006')!;

    assert.equal(r1.supportingReportCount, 2);
    assert.deepEqual(r1.reportRelation?.supportingReportIds, ['CPT-2026-002', 'CPT-2026-003']);
    assert.equal(r1.reportRelation?.relationStatus, 'confirmed_supporting');
    assert.equal(r2.primaryReportId, 'CPT-2026-001');
    assert.equal(r3.primaryReportId, 'CPT-2026-001');
    assert.equal(r4.primaryReportId, null, 'Unlinked row must clear stale laporan.primary_report_id');
    assert.equal(r4.supportingReportCount, 0);
    assert.equal(r4.reportRelation?.relationStatus, 'none');
    assert.equal(r5.reportRelation?.relationStatus, 'related_pending');
    assert.equal(r6.reportRelation?.relationStatus, 'related_pending');
    assert.equal(r5.supportingReportCount, 0);

    // Public, Tracking, and Staff Serializer parity
    const pub1 = serializePublicReport(r1, { allReports: snapshot.reports });
    const pub2 = serializePublicReport(r2, { allReports: snapshot.reports });
    const track2 = serializeTrackingReport(r2, { allReports: snapshot.reports });
    const staff1 = serializeStaffReport(r1);
    assert.equal(pub1.supportingReportCount, 2);
    assert.equal(pub2.primaryReportId, 'CPT-2026-001');
    assert.equal(track2.primaryReportId, 'CPT-2026-001');
    assert.equal(staff1.supportingReportCount, 2);
    assert.deepEqual(staff1.reportRelation?.supportingReportIds, ['CPT-2026-002', 'CPT-2026-003']);
  });

  await runTest('2. Validasi graf multi-hop siklus (A->B->C, tolak C->A) & fail-closed saat syncSnapshotToPostgresTx', () => {
    const reports = [
      {
        id: 'CPT-A',
        status: 'diterima' as const,
        primaryReportId: null,
        reportRelation: {
          relationRole: 'primary' as const,
          primaryReportId: null,
          supportingReportIds: ['CPT-B'],
          relationStatus: 'confirmed_supporting' as const,
        },
      },
      {
        id: 'CPT-B',
        status: 'diterima' as const,
        primaryReportId: 'CPT-A',
        reportRelation: {
          relationRole: 'primary' as const,
          primaryReportId: 'CPT-A',
          supportingReportIds: ['CPT-C'],
          relationStatus: 'confirmed_supporting' as const,
        },
      },
      {
        id: 'CPT-C',
        status: 'diterima' as const,
        primaryReportId: 'CPT-B',
        reportRelation: {
          relationRole: 'supporting' as const,
          primaryReportId: 'CPT-B',
          supportingReportIds: [],
          relationStatus: 'confirmed_supporting' as const,
        },
      },
    ];

    // Attempting C -> A must fail (multi-hop cycle + supporting/primary rules)
    const cycleRes = validateConfirmSupportingGraph(reports, 'CPT-C', 'CPT-A');
    assert.equal(cycleRes.ok, false);
    if (!cycleRes.ok) {
      assert.equal(cycleRes.statusCode, 409);
    }

    // Hydrate must also reject anomalous cycles cleanly if ever encountered in DB
    const anomalousRows: PgReportRelationRow[] = [
      { id: 'r1', primary_report_id: 'CPT-A', related_report_id: 'CPT-B', relation_status: 'confirmed_supporting', updated_by: 'sys' },
      { id: 'r2', primary_report_id: 'CPT-B', related_report_id: 'CPT-C', relation_status: 'confirmed_supporting', updated_by: 'sys' },
      { id: 'r3', primary_report_id: 'CPT-C', related_report_id: 'CPT-A', relation_status: 'confirmed_supporting', updated_by: 'sys' },
    ];
    const hydrated = hydrateReportsWithPgRelations(
      [
        { ...makeReportBase('CPT-A') },
        { ...makeReportBase('CPT-B') },
        { ...makeReportBase('CPT-C') },
      ],
      anomalousRows
    );
    // CPT-A -> CPT-B stands, CPT-B->CPT-C and CPT-C->CPT-A dropped cleanly without infinite loop
    const hydA = hydrated.find((r) => r.id === 'CPT-A')!;
    const hydB = hydrated.find((r) => r.id === 'CPT-B')!;
    const hydC = hydrated.find((r) => r.id === 'CPT-C')!;
    assert.equal(hydA.supportingReportCount, 1);
    assert.equal(hydB.primaryReportId, 'CPT-A');
    assert.equal(hydC.primaryReportId, null);
  });

  // =========================================================================
  // PART 2: Full HTTP End-to-End Tests with CIGAP_STORAGE_DRIVER=postgres
  // =========================================================================
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cigap-pg-relations-'));
  const sim = createRelationalPgSimulator();
  const prevEnv: Record<string, string | undefined> = {
    NODE_ENV: process.env.NODE_ENV,
    CIGAP_STORAGE_DRIVER: process.env.CIGAP_STORAGE_DRIVER,
    CIGAP_MEDIA_DRIVER: process.env.CIGAP_MEDIA_DRIVER,
    CIGAP_DATA_DIR: process.env.CIGAP_DATA_DIR,
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED,
    VERCEL: process.env.VERCEL,
  };

  const superAdminUsername = 'superadmin.pg';
  const superAdminPassword = 'SuperPgPassword!2026';
  process.env.NODE_ENV = 'test';
  process.env.CIGAP_STORAGE_DRIVER = 'postgres';
  process.env.CIGAP_MEDIA_DRIVER = 'local_disk';
  process.env.CIGAP_DATA_DIR = tmpDataDir;
  process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/cigap_test';
  delete process.env.DATABASE_URL_UNPOOLED;
  delete process.env.VERCEL;

  setPostgresPoolOverrideForTesting(sim.mockPool);

  let server: http.Server | null = null;
  try {
    const { createCigapServerApp } = await import('../server.ts');
    const app = createCigapServerApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const loginAs = async (body: Record<string, string>) => {
      const res = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 200, `Login failed: ${res.status}`);
      const json = (await res.json()) as { csrfToken: string };
      const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
      return { cookie, csrfToken: json.csrfToken };
    };

    const bootRes = await fetch(`${baseUrl}/api/admin/bootstrap-super-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        username: superAdminUsername,
        fullName: 'Super Admin PG',
        password: superAdminPassword,
        department: 'Posko Kecamatan Ciputat',
      }),
    });
    assert.equal(bootRes.status, 201, `Bootstrap failed: ${bootRes.status}`);

    const superAdmin = await loginAs({
      username: superAdminUsername,
      password: superAdminPassword,
    });
    const createStaffRes = await fetch(`${baseUrl}/api/admin/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: superAdmin.cookie,
        'X-CSRF-Token': superAdmin.csrfToken,
      },
      body: JSON.stringify({
        username: 'verifikator.pg',
        fullName: 'Verifikator PG',
        role: 'VERIFIKATOR',
        password: 'PasswordUjiPg123!',
      }),
    });
    assert.equal(createStaffRes.status, 201);
    const verifikator = await loginAs({
      username: 'verifikator.pg',
      password: 'PasswordUjiPg123!',
    });

    const submitReport = async (title: string, lat: number, lng: number) => {
      const res = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          title,
          description: `${title} sangat mengganggu pengguna jalan di Ciputat dan perlu segera ditangani.`,
          category: 'jalan_rusak',
          subtype: 'Aspal Berlubang',
          kelurahan: 'Ciputat',
          locationName: 'Jl. H. Usman Pasar Ciputat',
          coordinates: { lat, lng },
          identityMode: 'identified',
          reporterName: 'Budi Warga Ciputat',
          reporterPhone: '081234567890',
          isAnonymous: false,
        }),
      });
      assert.equal(res.status, 201);
      return (await res.json()) as {
        report: { id: string; upvotes: number; timeline: unknown[] };
        trackingToken: string;
      };
    };

    const repA = await submitReport('Jalan berlubang parah depan Pasar Ciputat', -6.3145, 106.7472);
    const repB = await submitReport('Lubang besar aspal jalan depan Pasar Ciputat', -6.3146, 106.74725);
    const repC = await submitReport('Aspal rusak berlubang di depan Pasar Ciputat', -6.3147, 106.7473);
    const repD = await submitReport('Kerusakan lubang aspal dekat Pasar Ciputat', -6.31455, 106.74722);

    const callRelEndpoint = async (
      targetId: string,
      payload: Record<string, unknown>
    ) => {
      return fetch(`${baseUrl}/api/admin/reports/${targetId}/relations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: verifikator.cookie,
          'X-CSRF-Token': verifikator.csrfToken,
        },
        body: JSON.stringify(payload),
      });
    };

    await runTest('3. PostgreSQL E2E: Membuat relasi pending (mark_related) menulis ke report_relations', async () => {
      const res = await callRelEndpoint(repB.report.id, {
        action: 'mark_related',
        relatedReportId: repA.report.id,
        reason: 'Dua laporan berdekatan 15m',
      });
      assert.equal(res.status, 200);

      const relRows = Array.from(sim.getState().report_relations.values());
      const activePending = relRows.filter((r) => r.relation_status === 'related_pending');
      assert.equal(activePending.length, 1);
      assert.equal(sim.getState().laporan.get(repA.report.id)?.supporting_report_count, 0);
      assert.equal(sim.getState().laporan.get(repB.report.id)?.supporting_report_count, 0);
    });

    await runTest('4. PostgreSQL E2E: Mengonfirmasi 2 supporting reports -> supporting_report_count=2 & data tiket tetap utuh', async () => {
      const c1 = await callRelEndpoint(repB.report.id, {
        action: 'confirm_supporting',
        relatedReportId: repA.report.id,
        primaryReportId: repA.report.id,
        reason: 'Tiket utama A, pendukung B',
      });
      assert.equal(c1.status, 200);

      const c2 = await callRelEndpoint(repC.report.id, {
        action: 'confirm_supporting',
        relatedReportId: repA.report.id,
        primaryReportId: repA.report.id,
        reason: 'Tiket utama A, pendukung C',
      });
      assert.equal(c2.status, 200);

      const state = sim.getState();
      assert.equal(state.laporan.get(repA.report.id)?.supporting_report_count, 2);
      assert.equal(state.laporan.get(repB.report.id)?.supporting_report_count, 0);
      assert.equal(state.laporan.get(repB.report.id)?.primary_report_id, repA.report.id);
      assert.equal(state.laporan.get(repC.report.id)?.primary_report_id, repA.report.id);

      // No stale pending row left behind for {A, B}
      const activeForAB = Array.from(state.report_relations.values()).filter(
        (r) =>
          ((r.primary_report_id === repA.report.id && r.related_report_id === repB.report.id) ||
            (r.primary_report_id === repB.report.id && r.related_report_id === repA.report.id)) &&
          (r.relation_status === 'confirmed_supporting' || r.relation_status === 'related_pending')
      );
      assert.equal(activeForAB.length, 1);
      assert.equal(activeForAB[0].relation_status, 'confirmed_supporting');
      assert.equal(activeForAB[0].primary_report_id, repA.report.id);

      // Ticket IDs, tracking tokens, timeline, & reporter identity preserved
      for (const rep of [repA, repB, repC]) {
        const tr = await fetch(
          `${baseUrl}/api/tracking/lookup?ticket=${encodeURIComponent(rep.report.id)}&token=${encodeURIComponent(rep.trackingToken)}`
        );
        assert.equal(tr.status, 200);
        const trJson = (await tr.json()) as { report: { id: string; upvotes: number; timeline: unknown[]; reporterDisplayName: string } };
        assert.equal(trJson.report.id, rep.report.id);
        assert.equal(trJson.report.upvotes, 1);
        assert.ok(trJson.report.timeline.length >= 1);
        assert.equal(trJson.report.reporterDisplayName, 'Budi W.');

        const staffRep = await fetch(`${baseUrl}/api/admin/reports/${rep.report.id}`, {
          headers: { Cookie: verifikator.cookie },
        });
        assert.equal(staffRep.status, 200);
        const staffJson = (await staffRep.json()) as {
          report: { reporterName?: string; reporterPhone?: string; reporterPhoneMasked?: string };
        };
        assert.equal(staffJson.report.reporterName, 'Budi Warga Ciputat');
        assert.equal('reporterPhone' in staffJson.report, false, 'Staff DTO must not leak raw phone');
        assert.ok(staffJson.report.reporterPhoneMasked, 'Masked phone must stay intact');
        assert.ok(state.laporan.get(rep.report.id)?.kontak_privat, 'Encrypted DB contact must stay intact');
      }
    });

    await runTest('5. PostgreSQL E2E: Menolak relasi terbalik, siklus rantai, dan >1 primary untuk supporting report (409)', async () => {
      // Reverse conflict (B primary, A supporting while A->B exists)
      const revRes = await callRelEndpoint(repA.report.id, {
        action: 'confirm_supporting',
        relatedReportId: repB.report.id,
        primaryReportId: repB.report.id,
      });
      assert.equal(revRes.status, 409);

      // Supporting report B cannot have second primary D
      const multiPrimaryRes = await callRelEndpoint(repB.report.id, {
        action: 'confirm_supporting',
        relatedReportId: repD.report.id,
        primaryReportId: repD.report.id,
      });
      assert.equal(multiPrimaryRes.status, 409);

      // Supporting report B cannot act as primary of D
      const chainRes = await callRelEndpoint(repD.report.id, {
        action: 'confirm_supporting',
        relatedReportId: repB.report.id,
        primaryReportId: repB.report.id,
      });
      assert.equal(chainRes.status, 409);

      // Direct syncSnapshotToPostgresTx fail-closed guard if corrupt multi-primary snapshot passed
      const corruptSnap = await loadSnapshotFromPostgres(sim.mockPool);
      const tamperedSnap: PgDatabaseSnapshot = {
        ...corruptSnap,
        reports: corruptSnap.reports.map((r) =>
          r.id === repC.report.id
            ? {
                ...r,
                primaryReportId: repD.report.id,
                reportRelation: {
                  relationRole: 'supporting',
                  primaryReportId: repD.report.id,
                  supportingReportIds: [],
                  relationStatus: 'confirmed_supporting',
                },
              }
            : r
        ),
      };
      // Note repA.supportingReportIds still contains repC while repC points to repD -> multi-primary conflict or mismatch
      // Explicitly make BOTH repA and repD list repC as supporting while repC lists repD
      const conflictSnap: PgDatabaseSnapshot = {
        ...tamperedSnap,
        reports: tamperedSnap.reports.map((r) =>
          r.id === repD.report.id
            ? {
                ...r,
                reportRelation: {
                  relationRole: 'primary',
                  primaryReportId: null,
                  supportingReportIds: [repC.report.id],
                  relationStatus: 'confirmed_supporting',
                },
              }
            : r
        ),
      };
      // Must fail-closed and roll back cleanly without altering committed counts
      await assert.rejects(() =>
        withPgLockedMutationTransaction(async (client) => {
          await syncSnapshotToPostgresTx(client, conflictSnap);
        }, sim.mockPool)
      );
      assert.equal(sim.getState().laporan.get(repA.report.id)?.supporting_report_count, 2);
      assert.equal(sim.getState().laporan.get(repC.report.id)?.primary_report_id, repA.report.id);
    });

    await runTest('6. PostgreSQL E2E: Unlink relasi mencatat status unlinked, hapus relasi aktif, & hitung ulang count', async () => {
      const u1 = await callRelEndpoint(repB.report.id, {
        action: 'unlink_relation',
        relatedReportId: repA.report.id,
        reason: 'Lepas B dari klaster A',
      });
      assert.equal(u1.status, 200);

      let state = sim.getState();
      assert.equal(state.laporan.get(repA.report.id)?.supporting_report_count, 1, 'C still confirmed -> count=1');
      assert.equal(state.laporan.get(repB.report.id)?.primary_report_id, null);
      const abRow = Array.from(state.report_relations.values()).find(
        (r) => r.primary_report_id === repA.report.id && r.related_report_id === repB.report.id
      );
      assert.equal(abRow?.relation_status, 'unlinked');

      const u2 = await callRelEndpoint(repC.report.id, {
        action: 'unlink_relation',
        relatedReportId: repA.report.id,
        reason: 'Lepas C dari klaster A',
      });
      assert.equal(u2.status, 200);

      state = sim.getState();
      assert.equal(state.laporan.get(repA.report.id)?.supporting_report_count, 0);
      assert.equal(state.laporan.get(repC.report.id)?.primary_report_id, null);
      const anyActive = Array.from(state.report_relations.values()).filter(
        (r) => r.relation_status === 'confirmed_supporting' || r.relation_status === 'related_pending'
      );
      assert.equal(anyActive.length, 0, 'Zero stale active relations should remain after unlinking all');
    });

    await runTest('7. PostgreSQL E2E: Re-link relasi yang pernah unlinked (pending, arah sama, & arah terbalik)', async () => {
      // Re-create pending relation after unlink
      const rePending = await callRelEndpoint(repB.report.id, {
        action: 'mark_related',
        relatedReportId: repA.report.id,
        reason: 'Ajukan tinjau ulang setelah dibatalkan',
      });
      assert.equal(rePending.status, 200);
      assert.equal(sim.getState().laporan.get(repA.report.id)?.supporting_report_count, 0);

      // Same direction: A primary, B supporting
      const reSame = await callRelEndpoint(repB.report.id, {
        action: 'confirm_supporting',
        relatedReportId: repA.report.id,
        primaryReportId: repA.report.id,
        reason: 'Hubungkan ulang arah sama',
      });
      assert.equal(reSame.status, 200);
      assert.equal(sim.getState().laporan.get(repA.report.id)?.supporting_report_count, 1);
      assert.equal(sim.getState().laporan.get(repB.report.id)?.primary_report_id, repA.report.id);

      // Unlink A-B
      assert.equal(
        (await callRelEndpoint(repB.report.id, { action: 'unlink_relation', relatedReportId: repA.report.id })).status,
        200
      );
      assert.equal(sim.getState().laporan.get(repA.report.id)?.supporting_report_count, 0);

      // Swapped direction: B primary, A supporting!
      const reSwap = await callRelEndpoint(repA.report.id, {
        action: 'confirm_supporting',
        relatedReportId: repB.report.id,
        primaryReportId: repB.report.id,
        reason: 'Balik arah setelah unlink sebelumnya',
      });
      assert.equal(reSwap.status, 200);

      const state = sim.getState();
      assert.equal(state.laporan.get(repB.report.id)?.supporting_report_count, 1);
      assert.equal(state.laporan.get(repA.report.id)?.supporting_report_count, 0);
      assert.equal(state.laporan.get(repA.report.id)?.primary_report_id, repB.report.id);
      assert.equal(state.laporan.get(repB.report.id)?.primary_report_id, null);

      const reloaded = await loadSnapshotFromPostgres(sim.mockPool);
      const relA = reloaded.reports.find((r) => r.id === repA.report.id)!;
      const relB = reloaded.reports.find((r) => r.id === repB.report.id)!;
      assert.equal(relB.supportingReportCount, 1);
      assert.equal(relA.primaryReportId, repB.report.id);
    });

    await runTest('8. PostgreSQL E2E: Rollback menjaga konsistensi laporan, report_relations, & audit_logs saat transaksi gagal', async () => {
      const beforeCountB = sim.getState().laporan.get(repB.report.id)?.supporting_report_count;
      const beforeAuditCount = sim.getState().audit_logs.size;
      const beforeRelSnapshot = Array.from(sim.getState().report_relations.values()).map((r) => ({
        id: r.id,
        status: r.relation_status,
      }));

      // Inject DB failure midway during UPDATE laporan recomputation step
      sim.injectNextFailureOn('UPDATE laporan l SET supporting_report_count');

      const failRes = await callRelEndpoint(repC.report.id, {
        action: 'confirm_supporting',
        relatedReportId: repB.report.id,
        primaryReportId: repB.report.id,
        reason: 'Harus rollback total saat error PG',
      });
      assert.equal(failRes.status, 500);

      // State must be rolled back completely!
      assert.equal(sim.getState().laporan.get(repB.report.id)?.supporting_report_count, beforeCountB);
      assert.equal(sim.getState().audit_logs.size, beforeAuditCount, 'Audit log write must rollback with failed tx');
      const afterRelSnapshot = Array.from(sim.getState().report_relations.values()).map((r) => ({
        id: r.id,
        status: r.relation_status,
      }));
      assert.deepEqual(afterRelSnapshot, beforeRelSnapshot);
    });

    await runTest('9. PostgreSQL E2E: Status ditolak otomatis memutus relasi aktif & mark_not_duplicate tercatat di PG', async () => {
      // Reject supporting report A while B->A is active -> B's supporting_report_count must drop to 0
      const rejectRes = await fetch(`${baseUrl}/api/reports/${repA.report.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: verifikator.cookie,
          'X-CSRF-Token': verifikator.csrfToken,
        },
        body: JSON.stringify({
          status: 'ditolak',
          rejectionReason: 'Laporan tidak valid saat verifikasi lapangan',
        }),
      });
      assert.equal(rejectRes.status, 200);
      assert.equal(sim.getState().laporan.get(repB.report.id)?.supporting_report_count, 0);

      // Mark not duplicate between C & D
      const notDupRes = await callRelEndpoint(repC.report.id, {
        action: 'mark_not_duplicate',
        relatedReportId: repD.report.id,
        reason: 'Berbeda ruas jalan',
      });
      assert.equal(notDupRes.status, 200);
      const hasNotDup = Array.from(sim.getState().report_relations.values()).some(
        (r) => r.relation_status === 'not_duplicate'
      );
      assert.equal(hasNotDup, true);
    });

    await runTest('10. PostgreSQL E2E: Audit event tercatat lengkap & tidak membocorkan PII, OTP, token, atau kredensial', async () => {
      const audits = Array.from(sim.getState().audit_logs.values());
      const relationAudits = audits.filter((a) => a.target_type === 'relation');
      const actions = new Set(relationAudits.map((a) => String(a.action)));

      assert.ok(actions.has('REPORT_RELATION_CREATED'));
      assert.ok(actions.has('REPORT_RELATION_CONFIRMED'));
      assert.ok(actions.has('REPORT_RELATION_CANCELLED'));
      assert.ok(actions.has('REPORT_RELATION_NOT_DUPLICATE'));

      const serializedAll = JSON.stringify(relationAudits);
      assert.ok(!serializedAll.includes('081234567890'), 'Must NEVER log citizen phone PII');
      assert.ok(!serializedAll.includes(repA.trackingToken), 'Must NEVER log raw tracking token');
      assert.ok(!serializedAll.includes(repB.trackingToken), 'Must NEVER log raw tracking token');
      assert.ok(!serializedAll.includes('PasswordUjiPg123!'), 'Must NEVER log staff credentials');
      assert.ok(!serializedAll.includes(superAdminPassword), 'Must NEVER log super admin password');

      // Ensure failed cycle sync in syncSnapshotToPostgresTx throws & rolls back via withPgLockedMutationTransaction
      const snap = await loadSnapshotFromPostgres(sim.mockPool);
      const badCycleSnap: PgDatabaseSnapshot = {
        ...snap,
        reports: snap.reports.map((r) => {
          if (r.id === repC.report.id) {
            return {
              ...r,
              primaryReportId: repB.report.id,
              reportRelation: {
                relationRole: 'primary',
                primaryReportId: repB.report.id,
                supportingReportIds: [repD.report.id],
                relationStatus: 'confirmed_supporting',
              },
            };
          }
          if (r.id === repB.report.id) {
            return {
              ...r,
              reportRelation: {
                relationRole: 'primary',
                primaryReportId: null,
                supportingReportIds: [repC.report.id],
                relationStatus: 'confirmed_supporting',
              },
            };
          }
          return r;
        }),
      };
      await assert.rejects(() =>
        withPgLockedMutationTransaction(async (client) => {
          await syncSnapshotToPostgresTx(client, badCycleSnap);
        }, sim.mockPool)
      );
    });
  } finally {
    setPostgresPoolOverrideForTesting(null);
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }

  if (legacyDbExisted) {
    assert.equal(sha256File(legacyDbPath), legacyDbHashBefore, 'data/cigap-db.json must remain untouched');
  } else {
    assert.equal(fs.existsSync(legacyDbPath), false);
  }

  const failed = results.filter((r) => !r.passed);
  console.log('--------------------------------------------------------------');
  console.log(`TOTAL: ${results.length} | PASS: ${results.length - failed.length} | FAIL: ${failed.length}`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

function makeReportBase(id: string) {
  return {
    id,
    title: `Laporan ${id}`,
    description: `Deskripsi ${id}`,
    category: 'jalan_rusak' as const,
    status: 'diterima' as const,
    kelurahan: 'Ciputat' as const,
    locationName: 'Jl. Ciputat',
    coordinates: { lat: -6.3145, lng: 106.7472 },
    isAnonymous: true,
    photoUrl: '',
    photos: [],
    createdAt: '01/04/2026',
    upvotes: 1,
    timeline: [],
  };
}

main().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
