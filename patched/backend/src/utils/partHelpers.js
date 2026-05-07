// ============================================================
// DSS PLM — Part Helpers  (revision increment, clone)
// ============================================================
'use strict';

function revIncrement(current = 'A') {
  const s = current.toUpperCase();
  let carry = true;
  let chars = s.split('');
  for (let i = chars.length - 1; i >= 0 && carry; i--) {
    if (chars[i] === 'Z') { chars[i] = 'A'; }
    else { chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1); carry = false; }
  }
  if (carry) chars.unshift('A');
  return chars.join('');
}

async function clonePart(pool, sourceId, newId, clonedBy) {
  const { rows: [src] } = await pool.query(`SELECT * FROM parts WHERE id = $1`, [sourceId]);
  if (!src) throw new Error(`Source part ${sourceId} not found`);

  const { rows: [cloned] } = await pool.query(
    `INSERT INTO parts
      (id, name, class, rev, status, material, cost, uom, supplier, lead_time,
       description, weight, finish, drawing_number, custom_fields, derived_from_id)
     VALUES ($1,$2,$3,'A','draft',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     RETURNING *`,
    [
      newId, src.name + ' (Clone)', src.class, src.material, src.cost,
      src.uom, src.supplier, src.lead_time, src.description,
      src.weight, src.finish, src.drawing_number || '',
      src.custom_fields || '{}', sourceId,
    ]
  );
  return cloned;
}

// ── Part type hierarchy (mirrors MQL classification) ───────────
const PART_TYPES_FLAT = [
  'Mechanical Part', 'Electrical Part', 'Material Part', 'Phantom Part',
  'Support Part', 'Tool Part', 'Synthetic Part', 'Kit Part',
  'Raw Material', 'Software Part',
];

/**
 * LIFECYCLE_TRANSITIONS — Draft → In Work → In Approval → Approved → Completed
 * Same for ALL part types.
 */
const LIFECYCLE_TRANSITIONS = {
  draft:       ['in_work'],
  in_work:     ['in_approval'],
  in_approval: ['approved', 'in_work'],
  approved:    ['completed', 'in_work'],
  completed:   [],
  // legacy aliases (don't break existing DB rows)
  frozen:      ['in_approval'],
  released:    ['completed'],
  obsolete:    [],
};

const LIFECYCLE_LABELS = {
  draft:       'Draft',
  in_work:     'In Work',
  in_approval: 'In Approval',
  approved:    'Approved',
  completed:   'Completed',
  // legacy
  frozen:      'Frozen',
  released:    'Released',
  obsolete:    'Obsolete',
};

const ROLES_FOR_TRANSITION = {
  completed: ['Release Manager', 'Admin', 'System Administrator'],
  approved:  ['Release Manager', 'Admin', 'System Administrator', 'Approver'],
};

function canUserTransition(role, toState) {
  const required = ROLES_FOR_TRANSITION[toState];
  if (!required) return true;
  return required.includes(role);
}

async function ensurePartTables(pool) {
  await pool.query(`
    DO $$ BEGIN
      ALTER TABLE parts ALTER COLUMN lead_time TYPE VARCHAR(50) USING lead_time::text;
    EXCEPTION WHEN others THEN NULL; END $$;

    -- Add part_type column to store the specific type (Mechanical Part, etc.)
    ALTER TABLE parts
      ADD COLUMN IF NOT EXISTS part_type           VARCHAR(100) DEFAULT 'Mechanical Part',
      ADD COLUMN IF NOT EXISTS drawing_number       VARCHAR(100) DEFAULT '',
      ADD COLUMN IF NOT EXISTS custom_fields        JSONB        DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS derived_from_id      VARCHAR(20)  DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS target_release_date  DATE         DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS target_cost          NUMERIC(12,2) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS spare_part           BOOLEAN      DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS weight_unit          VARCHAR(10)  DEFAULT 'g';

    -- Migrate old status values to new lifecycle
    UPDATE parts SET status = 'draft'       WHERE status = 'in_work'  AND TRUE;
    UPDATE parts SET status = 'completed'   WHERE status = 'released' AND TRUE;
    UPDATE parts SET status = 'in_approval' WHERE status = 'frozen'   AND TRUE;

    ALTER TABLE bom_entries
      ADD COLUMN IF NOT EXISTS ref_designator    VARCHAR(100) DEFAULT '',
      ADD COLUMN IF NOT EXISTS notes             TEXT         DEFAULT '',
      ADD COLUMN IF NOT EXISTS effectivity_from  DATE,
      ADD COLUMN IF NOT EXISTS effectivity_to    DATE,
      ADD COLUMN IF NOT EXISTS option_group_id   INTEGER;

    CREATE TABLE IF NOT EXISTS part_revisions (
      id            SERIAL       PRIMARY KEY,
      part_id       VARCHAR(20)  NOT NULL,
      rev           VARCHAR(20)  NOT NULL,
      snapshot      JSONB        NOT NULL,
      changed_by    VARCHAR(255),
      change_reason TEXT         DEFAULT '',
      changed_at    TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS part_relationships (
      id               SERIAL       PRIMARY KEY,
      part_id          VARCHAR(20)  NOT NULL,
      related_part_id  VARCHAR(20)  NOT NULL,
      type             VARCHAR(20)  NOT NULL CHECK (type IN ('alternate','substitute','spare')),
      effectivity_date DATE,
      approval_status  VARCHAR(20)  DEFAULT 'pending',
      created_by       VARCHAR(255),
      created_at       TIMESTAMPTZ  DEFAULT NOW(),
      UNIQUE (part_id, related_part_id, type)
    );

    CREATE TABLE IF NOT EXISTS bom_snapshots (
      id         SERIAL       PRIMARY KEY,
      part_id    VARCHAR(20)  NOT NULL,
      snapshot   JSONB        NOT NULL,
      label      VARCHAR(100) DEFAULT '',
      created_by VARCHAR(255),
      created_at TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS mbom_routes (
      id          SERIAL        PRIMARY KEY,
      part_id     VARCHAR(20)   NOT NULL,
      step_number INTEGER       NOT NULL,
      operation   TEXT          DEFAULT '',
      work_centre VARCHAR(100)  DEFAULT '',
      setup_time  NUMERIC(10,2) DEFAULT 0,
      cycle_time  NUMERIC(10,2) DEFAULT 0,
      notes       TEXT          DEFAULT '',
      created_at  TIMESTAMPTZ   DEFAULT NOW(),
      updated_at  TIMESTAMPTZ   DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS bom_option_groups (
      id          SERIAL       PRIMARY KEY,
      part_id     VARCHAR(20)  NOT NULL,
      group_name  VARCHAR(100) NOT NULL,
      is_required BOOLEAN      DEFAULT false,
      created_at  TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS saved_searches (
      id         SERIAL       PRIMARY KEY,
      user_id    VARCHAR(20)  NOT NULL,
      module     VARCHAR(50)  NOT NULL,
      name       VARCHAR(100) NOT NULL,
      filters    JSONB        DEFAULT '{}',
      is_shared  BOOLEAN      DEFAULT false,
      created_at TIMESTAMPTZ  DEFAULT NOW()
    );
  `);
}

module.exports = {
  revIncrement,
  clonePart,
  LIFECYCLE_TRANSITIONS,
  LIFECYCLE_LABELS,
  ROLES_FOR_TRANSITION,
  canUserTransition,
  ensurePartTables,
  PART_TYPES_FLAT,
};
