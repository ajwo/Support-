import { BigQuery } from "@google-cloud/bigquery";

export interface RecentEcardSummary {
  ecardId: number;
  name: string | null;
  purchased: number | null;
  active: number | null;
  liveDate: string | null;
  uniqueUrl: string | null;
}

export const BIGQUERY_SUMMARY_VERSION = 2;

export interface CustomerOrderSummary {
  found: boolean;
  queryVersion?: number;
  dataset: string;
  bqUserId: number | null;
  fullName: string | null;
  company: string | null;
  country: string | null;
  eligibleForLoyaltyBonus: boolean;
  orderCount: number;
  totalSpend: number;
  firstOrderYear: number | null;
  lastOrderAt: string | null;
  recentEcards: RecentEcardSummary[];
  syncedAt: string;
}

let cachedClient: BigQuery | null = null;

export function isBigQueryConfigured(): boolean {
  return Boolean(process.env.BIGQUERY_CREDENTIALS_JSON?.trim());
}

function getBigQueryClient(): BigQuery | null {
  if (cachedClient) return cachedClient;
  const rawCreds = process.env.BIGQUERY_CREDENTIALS_JSON?.trim();
  if (!rawCreds) return null;

  try {
    const credentials = JSON.parse(rawCreds) as {
      client_email?: string;
      private_key?: string;
      project_id?: string;
    };
    const projectId =
      process.env.BIGQUERY_PROJECT_ID?.trim() ||
      credentials.project_id ||
      "ecard-shack-481411";

    cachedClient = new BigQuery({
      projectId,
      credentials,
    });
    return cachedClient;
  } catch (err) {
    console.error("[BigQuery] Failed to parse BIGQUERY_CREDENTIALS_JSON:", err);
    return null;
  }
}

export function resolveBigQueryDataset(website?: {
  name?: string | null;
  domain?: string | null;
  orderConfig?: { dataset?: string | null } | null;
}): string {
  const configuredDataset = website?.orderConfig?.dataset?.trim();
  if (configuredDataset && /^[a-zA-Z0-9_]+$/.test(configuredDataset)) {
    return configuredDataset;
  }
  const haystack = `${website?.name ?? ""} ${website?.domain ?? ""}`.toLowerCase();
  if (haystack.includes("eco2greetings")) {
    return "aws_eco2greetings";
  }
  if (haystack.includes("ecardshack")) {
    return "aws_ecardshack";
  }
  const envDataset = process.env.BIGQUERY_DATASET?.trim() || "aws_ecardshack";
  return /^[a-zA-Z0-9_]+$/.test(envDataset) ? envDataset : "aws_ecardshack";
}

function unwrapBqTimestamp(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === "string") return val;
  if (typeof val === "object" && val !== null && "value" in val) {
    const inner = (val as { value?: unknown }).value;
    return typeof inner === "string" ? inner : inner ? String(inner) : null;
  }
  return String(val);
}

export async function fetchCustomerOrderSummary(
  email: string,
  dataset: string
): Promise<CustomerOrderSummary | null> {
  const client = getBigQueryClient();
  if (!client) return null;

  const safeDataset = /^[a-zA-Z0-9_]+$/.test(dataset)
    ? dataset
    : "aws_ecardshack";
  const projectId =
    process.env.BIGQUERY_PROJECT_ID?.trim() || "ecard-shack-481411";
  const safeProject = /^[a-zA-Z0-9_-]+$/.test(projectId)
    ? projectId
    : "ecard-shack-481411";

  const normalizedEmail = email.trim().toLowerCase();
  const nowIso = new Date().toISOString();

  const query = `
    WITH matched_users AS (
      SELECT
        id,
        first,
        last,
        company,
        country,
        eligible_for_loyalty_bonus
      FROM \`${safeProject}.${safeDataset}.users\`
      WHERE LOWER(TRIM(email_address)) = @email
    ),
    primary_user AS (
      SELECT
        id AS bq_user_id,
        TRIM(CONCAT(COALESCE(first, ''), ' ', COALESCE(last, ''))) AS full_name,
        company,
        country
      FROM matched_users
      ORDER BY id DESC
      LIMIT 1
    ),
    loyalty_agg AS (
      SELECT
        LOGICAL_OR(COALESCE(eligible_for_loyalty_bonus, 0) = 1) AS eligible_for_loyalty_bonus
      FROM matched_users
    ),
    invoice_agg AS (
      SELECT
        COUNT(*) AS order_count,
        ROUND(SUM(
          COALESCE(i.cardcost, 0)
          + COALESCE(i.treescost, 0)
          + COALESCE(i.eco2deliver_price, 0)
          + COALESCE(i.multiple_signatures_cost, 0)
          + COALESCE(i.branding_removal_cost, 0)
          + COALESCE(i.vat, 0)
          - COALESCE(i.discount, 0)
        ), 2) AS total_spend,
        EXTRACT(YEAR FROM MIN(COALESCE(i.paid_at, i.created_at))) AS first_order_year,
        MAX(COALESCE(i.paid_at, i.created_at)) AS last_order_at
      FROM \`${safeProject}.${safeDataset}.eco_invoices\` i
      INNER JOIN matched_users u ON u.id = i.user_id
      WHERE i.deleted_at IS NULL
        AND (
          i.paid_at IS NOT NULL
          OR LOWER(COALESCE(i.payment_status, '')) IN ('paid', 'ok', 'complete', 'completed', 'succeeded')
          OR LOWER(COALESCE(i.payment_state, '')) IN ('paid', 'ok', 'complete', 'completed', 'succeeded')
          OR LOWER(COALESCE(i.sagepay_status, '')) IN ('ok', 'authenticated', 'registered')
        )
    ),
    ecard_agg AS (
      SELECT
        ARRAY_AGG(
          STRUCT(
            e.id AS ecard_id,
            e.name,
            e.purchased,
            e.active,
            e.live_date,
            e.unique_url
          )
          ORDER BY e.id DESC
          LIMIT 5
        ) AS recent_ecards
      FROM \`${safeProject}.${safeDataset}.eco_user_ecards\` e
      INNER JOIN matched_users u ON u.id = e.user_id
      WHERE e.deleted_at IS NULL
    )
    SELECT
      pu.bq_user_id,
      pu.full_name,
      pu.company,
      pu.country,
      COALESCE(la.eligible_for_loyalty_bonus, FALSE) AS eligible_for_loyalty_bonus,
      COALESCE(inv.order_count, 0) AS order_count,
      COALESCE(inv.total_spend, 0) AS total_spend,
      inv.first_order_year,
      inv.last_order_at,
      ec.recent_ecards
    FROM primary_user pu
    CROSS JOIN loyalty_agg la
    CROSS JOIN invoice_agg inv
    CROSS JOIN ecard_agg ec
    LIMIT 1
  `;

  const [rows] = await client.query({
    query,
    params: { email: normalizedEmail },
  });

  if (!rows || rows.length === 0) {
    return {
      found: false,
      queryVersion: BIGQUERY_SUMMARY_VERSION,
      dataset: safeDataset,
      bqUserId: null,
      fullName: null,
      company: null,
      country: null,
      eligibleForLoyaltyBonus: false,
      orderCount: 0,
      totalSpend: 0,
      firstOrderYear: null,
      lastOrderAt: null,
      recentEcards: [],
      syncedAt: nowIso,
    };
  }

  const row = rows[0] as Record<string, unknown>;
  const rawEcards = Array.isArray(row.recent_ecards) ? row.recent_ecards : [];
  const recentEcards: RecentEcardSummary[] = rawEcards.map((item) => {
    const rec = item as Record<string, unknown>;
    return {
      ecardId: Number(rec.ecard_id ?? 0),
      name: rec.name ? String(rec.name) : null,
      purchased: rec.purchased != null ? Number(rec.purchased) : null,
      active: rec.active != null ? Number(rec.active) : null,
      liveDate: rec.live_date ? String(rec.live_date) : null,
      uniqueUrl: rec.unique_url ? String(rec.unique_url) : null,
    };
  });

  return {
    found: true,
    queryVersion: BIGQUERY_SUMMARY_VERSION,
    dataset: safeDataset,
    bqUserId: row.bq_user_id != null ? Number(row.bq_user_id) : null,
    fullName: row.full_name ? String(row.full_name).trim() || null : null,
    company: row.company ? String(row.company).trim() || null : null,
    country: row.country ? String(row.country).trim() || null : null,
    eligibleForLoyaltyBonus: Boolean(row.eligible_for_loyalty_bonus),
    orderCount: Number(row.order_count ?? 0),
    totalSpend: Number(row.total_spend ?? 0),
    firstOrderYear:
      row.first_order_year != null ? Number(row.first_order_year) : null,
    lastOrderAt: unwrapBqTimestamp(row.last_order_at),
    recentEcards,
    syncedAt: nowIso,
  };
}
