// ============================================================
// FILE    : seed-acme.js
// PATH    : backend/src/utils/seed-acme.js
//
// PURPOSE
//   Comprehensive, realistic seed data for the ACME tenant database.
//   Covers ALL modules: documents, parts, change, quality, CAPA,
//   issues, projects, programs, users, teams, roles, workflow templates.
//
// USAGE
//   Run manually (do NOT auto-run on startup):
//     node src/utils/seed-acme.js
//   OR via admin API:
//     POST /api/search/reindex-full   (triggers reindex after seeding)
//
//   This script is IDEMPOTENT — safe to run multiple times.
//   All inserts use ON CONFLICT DO NOTHING to skip existing rows.
//
// CONFIG
//   Edit the constants below to adjust prefix patterns, status lists,
//   or add new rows without changing any other file.
// ============================================================
'use strict';

require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const { getTenantPool } = require('./db');

const TARGET_DB = process.env.SEED_DB || 'dss_plm_acme';

// ── Configurable document types and their prefixes ────────────
// Mirrors backend/src/config/constants.js DOC_PREFIX_MAP
const DOC_TYPES = [
  { type: 'SOP',           prefix: 'SOP'  },
  { type: 'Work Instruction', prefix: 'WI' },
  { type: 'Drawing',       prefix: 'DWG'  },
  { type: 'Specification', prefix: 'SPEC' },
  { type: 'Report',        prefix: 'RPT'  },
  { type: 'Manual',        prefix: 'MAN'  },
  { type: 'Procedure',     prefix: 'SOP'  },
  { type: 'Test Plan',     prefix: 'RPT'  },
  { type: 'Design',        prefix: 'DES'  },
  { type: 'Template',      prefix: 'TPL'  },
  { type: 'Form',          prefix: 'FRM'  },
  { type: 'ECO',           prefix: 'ECO'  },
];

async function seed() {
  console.log(`\n🌱  Seeding database: ${TARGET_DB}`);
  const pool = await getTenantPool(TARGET_DB);

  // ── Users ─────────────────────────────────────────────────
  await pool.query(`
    INSERT INTO users (id,name,email,password,role,dept,status,permissions,avatar,last_login,is_super_admin) VALUES
    ('USR-001','Admin User','admin@acme.com','$2b$12$KIp4Ns4A.rA9mVFuN2b63.7oVhSTJ8GkBcJBP2vGJxv3BwD2N2z2i','System Administrator','IT','active','["all"]','A',NOW(),TRUE),
    ('USR-002','John Smith','john.smith@acme.com','$2b$12$KIp4Ns4A.rA9mVFuN2b63.7oVhSTJ8GkBcJBP2vGJxv3BwD2N2z2i','Engineering Lead','Engineering','active','["documents","parts","change","quality","capa","projects","issues"]','J',NOW(),FALSE),
    ('USR-003','Sarah Lee','sarah.lee@acme.com','$2b$12$KIp4Ns4A.rA9mVFuN2b63.7oVhSTJ8GkBcJBP2vGJxv3BwD2N2z2i','Quality Engineer','Quality','active','["documents","quality","capa","change","issues"]','S',NOW(),FALSE),
    ('USR-004','Mike Chen','mike.chen@acme.com','$2b$12$KIp4Ns4A.rA9mVFuN2b63.7oVhSTJ8GkBcJBP2vGJxv3BwD2N2z2i','Design Engineer','Engineering','active','["documents","parts","change","issues"]','M',NOW(),FALSE),
    ('USR-005','Lisa Park','lisa.park@acme.com','$2b$12$KIp4Ns4A.rA9mVFuN2b63.7oVhSTJ8GkBcJBP2vGJxv3BwD2N2z2i','Procurement','Supply Chain','active','["parts","projects"]','L',NOW(),FALSE),
    ('USR-006','David Raj','david.raj@acme.com','$2b$12$KIp4Ns4A.rA9mVFuN2b63.7oVhSTJ8GkBcJBP2vGJxv3BwD2N2z2i','Quality Inspector','Quality','active','["quality","capa"]','D',NOW(),FALSE),
    ('USR-007','Priya Nair','priya.nair@acme.com','$2b$12$KIp4Ns4A.rA9mVFuN2b63.7oVhSTJ8GkBcJBP2vGJxv3BwD2N2z2i','Project Manager','PMO','active','["projects","documents","issues"]','P',NOW(),FALSE),
    ('USR-008','Tom Wilson','tom.wilson@acme.com','$2b$12$KIp4Ns4A.rA9mVFuN2b63.7oVhSTJ8GkBcJBP2vGJxv3BwD2N2z2i','CAPA Manager','Quality','active','["capa","quality","documents"]','T',NOW(),FALSE)
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ Users');

  // ── Doc sequences (so nextDocNumber returns correct values) ──
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  await pool.query(`
    INSERT INTO doc_sequences (prefix,year_month,last_seq) VALUES
    ('SOP', $1, 5), ('WI', $1, 3), ('DWG', $1, 4), ('SPEC', $1, 3),
    ('RPT', $1, 5), ('MAN', $1, 2), ('DES', $1, 2), ('TPL', $1, 2),
    ('FRM', $1, 1), ('ECO', $1, 2)
    ON CONFLICT (prefix,year_month) DO NOTHING
  `, [ym]);
  console.log('  ✓ Doc sequences');

  // ── Documents (realistic variety across all types) ────────
  await pool.query(`
    INSERT INTO documents (id,document_number,title,type,rev,status,lifecycle_state,owner,owner_id,description,tags,confidentiality,is_controlled,released_at,modified) VALUES
    ('DOC-0001','SOP-${ym}-0001','Main Assembly Procedure — Gear Housing','SOP','Rev C','released','released','John Smith','USR-002','Complete assembly procedure for gear housing with torque specs and inspection criteria','["assembly","mechanical","gear"]','Internal',true,'2026-04-01',CURRENT_DATE),
    ('DOC-0002','SPEC-${ym}-0001','Material Specification — Aluminum 6061-T6','Specification','Rev B','in_review','in_review','Sarah Lee','USR-003','Material specification for primary structural aluminum alloy. Hardness, tensile, conductivity requirements.','["material","aluminum","spec"]','Internal',true,null,CURRENT_DATE),
    ('DOC-0003','SOP-${ym}-0002','Final Inspection Procedure — Q-Control','SOP','Rev A','approved','approved','Mike Chen','USR-004','Standard QC procedure for final product inspection — dimensional, visual, functional checks','["quality","inspection","procedure"]','Internal',true,null,CURRENT_DATE),
    ('DOC-0004','RPT-${ym}-0001','ESS Test Plan — Model X Environmental Screening','Test Plan','Rev A','draft','draft','Admin User','USR-001','Environmental Stress Screening test plan for Model X product validation. Thermal, vibration, humidity.','["test","validation","ess"]','Confidential',true,null,CURRENT_DATE),
    ('DOC-0005','RPT-${ym}-0002','Supplier Qualification Report — ABC Metals','Report','Rev D','released','released','John Smith','USR-002','Full supplier qualification report for ABC Metals. Audit results, sample testing, certifications.','["supplier","qualification","metals"]','Confidential',true,'2026-03-15',CURRENT_DATE),
    ('DOC-0006','WI-${ym}-0001','Work Instruction — Motor Mount Assembly','Work Instruction','Rev B','in_review','in_review','Sarah Lee','USR-003','Step-by-step motor mount assembly work instruction with tooling list and torque table','["assembly","motor","work-instruction"]','Internal',true,null,CURRENT_DATE),
    ('DOC-0007','DWG-${ym}-0001','Engineering Drawing — Output Shaft Assembly','Drawing','Rev A','draft','draft','Mike Chen','USR-004','Detail drawing for output shaft sub-assembly. GD&T per ASME Y14.5.','["drawing","shaft","gdt"]','Internal',true,null,CURRENT_DATE),
    ('DOC-0008','MAN-${ym}-0001','Product Manual — Customer Edition Rev 3','Manual','Rev C','released','released','Admin User','USR-001','Customer-facing product operation manual. Installation, operation, maintenance sections.','["manual","customer"]','Public',false,'2026-02-20',CURRENT_DATE),
    ('DOC-0009','RPT-${ym}-0003','FMEA Report — Gear Housing Assembly','Report','Rev B','approved','approved','Sarah Lee','USR-003','Failure Mode and Effects Analysis for gear housing assembly. RPN scoring, mitigation actions.','["fmea","risk","gear"]','Internal',true,null,CURRENT_DATE),
    ('DOC-0010','SOP-${ym}-0003','Production Control Plan — Line A','SOP','Rev A','in_review','in_review','John Smith','USR-002','Production control plan for Line A covering all critical dimensions and process parameters','["production","control-plan","line-a"]','Internal',true,null,CURRENT_DATE),
    ('DOC-0011','DWG-${ym}-0002','Engineering Drawing — Bearing Housing','Drawing','Rev C','released','released','Mike Chen','USR-004','Bearing housing detail drawing with tolerance callouts and surface finish requirements','["drawing","bearing","housing"]','Internal',true,'2026-03-01',CURRENT_DATE),
    ('DOC-0012','SPEC-${ym}-0002','PCB Specification — Power Supply Rev 2','Specification','Rev B','approved','approved','Admin User','USR-001','PCB material, layer stack, impedance and finish specification for 24VDC power supply board','["pcb","electrical","spec"]','Internal',true,null,CURRENT_DATE),
    ('DOC-0013','DES-${ym}-0001','Design Report — Motor Mount Weight Reduction','Design','Rev A','draft','draft','Mike Chen','USR-004','Design analysis for motor mount weight reduction using topology optimization. FEA results included.','["design","fea","topology"]','Confidential',true,null,CURRENT_DATE),
    ('DOC-0014','ECO-${ym}-0001','Engineering Change Order — Gear Material 4140→4340','ECO','Rev A','approved','approved','John Smith','USR-002','ECO to change gear material from 4140 to 4340 steel for improved fatigue strength at elevated temperature','["eco","change","gear","material"]','Internal',true,null,CURRENT_DATE),
    ('DOC-0015','DWG-${ym}-0003','Engineering Drawing — PCB Assembly Layout','Drawing','Rev A','released','released','Admin User','USR-001','PCB assembly drawing showing component placement, solder mask, and silkscreen details','["pcb","drawing","assembly"]','Internal',true,'2026-04-10',CURRENT_DATE)
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ Documents');

  // ── Document versions ──────────────────────────────────────
  await pool.query(`
    INSERT INTO document_versions (document_id,version_number,major_version,minor_version,revision_label,change_description,created_by,created_by_id) VALUES
    ('DOC-0001',1,1,0,'Rev A','Initial release','John Smith','USR-002'),
    ('DOC-0001',2,2,0,'Rev B','Updated torque specifications per new test data','John Smith','USR-002'),
    ('DOC-0001',3,3,0,'Rev C','Final revision incorporating ECR-2026-001 changes','John Smith','USR-002'),
    ('DOC-0002',1,1,0,'Rev A','Initial draft for review','Sarah Lee','USR-003'),
    ('DOC-0002',2,1,1,'Rev B','Updated hardness and tensile requirements','Sarah Lee','USR-003'),
    ('DOC-0003',1,1,0,'Rev A','Initial version','Mike Chen','USR-004'),
    ('DOC-0004',1,1,0,'Rev A','Initial draft','Admin User','USR-001'),
    ('DOC-0005',4,4,0,'Rev D','Annual supplier review update','John Smith','USR-002'),
    ('DOC-0006',2,1,1,'Rev B','Updated torque specs per new motor supplier data','Sarah Lee','USR-003'),
    ('DOC-0007',1,1,0,'Rev A','Initial draft','Mike Chen','USR-004'),
    ('DOC-0008',3,3,0,'Rev C','Customer Rev 3 — added troubleshooting section','Admin User','USR-001'),
    ('DOC-0009',2,2,0,'Rev B','Updated RPN scores after mitigation actions','Sarah Lee','USR-003'),
    ('DOC-0011',3,3,0,'Rev C','Final drawing per manufacturing feedback','Mike Chen','USR-004'),
    ('DOC-0014',1,1,0,'Rev A','Initial ECO document','John Smith','USR-002'),
    ('DOC-0015',1,1,0,'Rev A','Initial release','Admin User','USR-001')
    ON CONFLICT DO NOTHING
  `);
  console.log('  ✓ Document versions');

  // ── Parts ─────────────────────────────────────────────────
  await pool.query(`
    INSERT INTO parts (id,name,class,rev,status,material,cost,uom,supplier,lead_time,description,weight,finish,owner_id) VALUES
    ('PN-00123','Gear Housing Assembly','Mechanical','C','released','Aluminum 6061-T6',245.00,'Each','ABC Metals',14,'Main gear housing assembly for Model X drivetrain','2.4 kg','Anodize Type II','USR-002'),
    ('PN-00124','Drive Gear — 48 Tooth','Mechanical','B','released','Steel 4340',42.50,'Each','XYZ Parts',7,'48-tooth helical drive gear. Heat treated HRC 58-62.','0.6 kg','Heat Treat + Grind','USR-002'),
    ('PN-00125','Bearing Housing — Main','Mechanical','A','released','Cast Iron GG25',55.00,'Each','ABC Metals',10,'Precision bearing housing with 4-bolt flange','1.1 kg','Machine + Paint','USR-004'),
    ('PN-00321','Power Supply PCB — 24VDC','Electronic','A','review','FR4 PCB',132.00,'Each','ElecParts Co.',21,'Main power supply board 24VDC 10A switching','0.1 kg','Conformal Coat','USR-001'),
    ('PN-00456','Motor Mount Bracket','Mechanical','B','released','SS 304',19.50,'Each','BoltFast Inc.',5,'Motor mounting bracket — 4-hole bolt pattern','0.3 kg','Passivate','USR-004'),
    ('PN-00789','Output Shaft — Main','Mechanical','A','draft','Steel 4340',71.20,'Each','XYZ Parts',14,'Main output shaft with keyway and threads at both ends','0.8 kg','Ground Polish','USR-004'),
    ('PN-00555','Hex Bolt M8×25 DIN933','Fastener','—','released','Grade 8.8',0.48,'Each','BoltFast Inc.',2,'Standard hex bolt — DIN 933 Grade 8.8. Zinc plated.','0.02 kg','Zinc Plate','USR-005'),
    ('PN-00666','O-Ring Seal Kit — Housing','Seal','A','released','NBR 70',12.80,'Kit','SealTech Ltd.',3,'Complete O-ring kit for gear housing. 12 seals included.','0.05 kg','N/A','USR-005'),
    ('PN-00777','Motor — BLDC 48V 2kW','Electronic','A','review','N/A',285.00,'Each','MotorTech GmbH',28,'Brushless DC motor 48V 2kW with encoder feedback','1.8 kg','Anodized Housing','USR-002'),
    ('PN-00888','Encoder — Magnetic 1024PPR','Electronic','A','released','N/A',48.00,'Each','ElecParts Co.',14,'Magnetic rotary encoder 1024 pulses/rev 5V TTL','0.05 kg','N/A','USR-002'),
    ('PN-00999','Keyway — 8×7×50mm','Mechanical','—','released','Steel 1045',1.20,'Each','BoltFast Inc.',5,'Parallel key 8×7×50 per DIN 6885. Mild steel.','0.02 kg','None','USR-004'),
    ('PN-01001','Shaft Seal — Input Side','Seal','A','released','FKM',8.50,'Each','SealTech Ltd.',5,'Input shaft lip seal. FKM material for oil resistance.','0.01 kg','N/A','USR-005')
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ Parts');

  // ── BOM entries ────────────────────────────────────────────
  await pool.query(`
    INSERT INTO bom_entries (parent_id,part_id,name,qty,uom,find_no,children) VALUES
    ('PN-00123','PN-00124','Drive Gear — 48T',2,'Each','10','[]'),
    ('PN-00123','PN-00125','Bearing Housing',1,'Each','20','[]'),
    ('PN-00123','PN-00456','Motor Mount Bracket',1,'Each','30','[]'),
    ('PN-00123','PN-00555','Hex Bolt M8×25',12,'Each','40','[]'),
    ('PN-00123','PN-00666','O-Ring Seal Kit',1,'Kit','50','[]'),
    ('PN-00123','PN-01001','Shaft Seal — Input',2,'Each','60','[]'),
    ('PN-00123','PN-00999','Keyway 8×7×50',2,'Each','70','[]')
    ON CONFLICT DO NOTHING
  `);
  console.log('  ✓ BOM entries');

  // ── Engineering Change Requests (ECR) ─────────────────────
  await pool.query(`
    INSERT INTO engineering_change_requests (id,title,priority,status,part_id,requested_by,requested_date,type,description,impact) VALUES
    ('ECR-2026-001','Change gear material 4140→4340 steel for fatigue life improvement','High','approved','PN-00124','John Smith','2026-03-28','Design Change','Model X gear failures at elevated temperature traced to 4140 steel. 4340 provides superior fatigue strength.','Unit cost +$4. Tooling qualification needed. Lead time +2 weeks during transition.'),
    ('ECR-2026-002','Qualify TechCircuit as alternate PCB supplier for PN-00321','Medium','draft','PN-00321','Sarah Lee','2026-04-01','Supplier Change','Single-source risk for PCB supplier. TechCircuit passed initial audit. Needs production qualification samples.','15% cost reduction. 4-week qualification period needed.'),
    ('ECR-2026-003','Add secondary O-ring groove to PN-00125 bearing housing','Critical','implementing','PN-00125','Mike Chen','2026-03-20','Design Change','Field returns showing bearing lubricant leakage. Root cause: single O-ring groove insufficient under thermal cycling.','Drawing change required. New tooling for machining. Estimated $12K tooling cost.'),
    ('ECR-2026-004','Firmware v3.2 — add field diagnostics mode and data logging','Low','review','','Admin User','2026-03-15','Software Change','Customer request for real-time diagnostics via serial port. Add structured logging to flash memory.','Software only. OTA update capable. QA regression test plan required.'),
    ('ECR-2026-005','Update motor mount assembly torque specs per new motor supplier','Medium','closed','PN-00456','Sarah Lee','2026-03-10','Documentation Change','New motor from MotorTech GmbH requires different mounting torque specification. Update WI and assembly SOP.','Documentation only. No part changes.'),
    ('ECR-2026-006','Redesign output shaft keyway to eliminate fretting fatigue','High','draft','PN-00789','Mike Chen','2026-04-20','Design Change','PN-00789 output shaft shows fretting wear at keyway after 500hr test. Redesign keyway profile to reduce stress concentration.','New drawing required. Likely $8K tooling change. Benefits exceed cost.')
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ ECRs');

  // ── Change Requests (CR — from change management module) ──
  await pool.query(`
    INSERT INTO change_requests (id,title,description,priority,status,initiator,initiator_id,approver,approver_id,linked_parts,linked_documents,revision) VALUES
    ('CR-2026-001','Implement PCB layout change to reduce EMI emissions','EMI testing on Model X shows excessive conducted emissions at 150 kHz. PCB layout redesign with improved ground plane and filter placement required.','High','in_approval','Mike Chen','USR-004','John Smith','USR-002','["PN-00321"]','["DOC-0012"]',1),
    ('CR-2026-002','Update FMEA to include new failure modes from field data','6-month field data reveals two new failure modes not in original FMEA. Risk assessment and mitigation actions required.','Medium','draft','Sarah Lee','USR-003','Admin User','USR-001','[]','["DOC-0009"]',1),
    ('CR-2026-003','Supplier audit finding — update incoming inspection procedure','Supplier audit (ABC Metals) found gap in incoming material certification verification. Update IQC procedure to add cert check step.','Medium','approved','Sarah Lee','USR-003','Admin User','USR-001','[]','["DOC-0003","DOC-0010"]',1)
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ Change Requests');

  // ── Issues ────────────────────────────────────────────────
  await pool.query(`
    INSERT INTO issues (id,title,severity,status,assignee,assignee_id,module,created_date,description,linked_ecr) VALUES
    ('ISS-001','Gear housing torque test failure at 120°C — 15 units','Critical','open','John Smith','USR-002','quality','2026-03-29','Gear housing assembly fails torque specification of 45 Nm at 120°C operating temperature. 15 units affected from batch 2026-Q1.','ECR-2026-001'),
    ('ISS-002','PCB capacitor footprint mismatch in BOM Rev A','High','open','Mike Chen','USR-004','parts','2026-03-30','BOM revision A for PN-00321 specifies 0805 footprint but PCB layout has 0603. Procurement placed order for wrong size.','ECR-2026-002'),
    ('ISS-003','Drawing DOC-0007 — incorrect thread callout on detail B','Low','resolved','Sarah Lee','USR-003','documents','2026-03-25','Output shaft drawing shows M10×1.5 thread on detail B but should be M10×1.0 per standard. Risk of incorrect tooling.',''),
    ('ISS-004','ECR-2026-003 approval blocked — approver on leave','Medium','open','Admin User','USR-001','change','2026-04-01','ECR-2026-003 approval workflow stalled. Primary approver (J. Smith) on vacation until April 15. Critical path impact.','ECR-2026-003'),
    ('ISS-005','Firmware v3.2 upload fails on 15% of production units','Critical','open','Mike Chen','USR-004','quality','2026-04-04','Production test shows firmware upload fails on approximately 15% of units. Root cause under investigation. Possible flash memory variant issue.','ECR-2026-004'),
    ('ISS-006','Supplier delivery delay — ABC Metals batch shortage','High','open','Lisa Park','USR-005','parts','2026-04-10','ABC Metals notified 3-week delay on next PN-00123 housing delivery due to raw material shortage. Production schedule impact.',''),
    ('ISS-007','O-ring hardness out of specification — batch NCR-003','High','open','Sarah Lee','USR-003','quality','2026-04-12','O-ring batch from SealTech Ltd. measures Shore A 62±2 vs spec 70±5. 50 units affected. Linked to NCR-003.',''),
    ('ISS-008','Motor encoder signal noise — 3 field returns','Medium','open','John Smith','USR-002','quality','2026-04-15','3 field returns showing erratic motor position feedback. Oscilloscope shows ~200mV noise on encoder signals. EMI related.','ECR-2026-001')
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ Issues');

  // ── NCRs (Non-Conformance Reports) ────────────────────────
  await pool.query(`
    INSERT INTO non_conformance_reports (id,title,severity,status,assignee,assignee_id,part_id,ncr_date,qty,disposition,linked_capa,description) VALUES
    ('NCR-001','Gear housing OD oversize — batch 2026-Q1','Major','open','John Smith','USR-002','PN-00123','2026-04-01',15,'Hold','CAPA-001','Gear housing outer diameter measures 85.07mm vs 85.00+0.00/-0.05mm specification on 15 of 50 incoming units.'),
    ('NCR-002','PCB surface finish bare spots — Batch 2024-Q1','Minor','open','Sarah Lee','USR-003','PN-00321','2026-04-02',3,'Return to Supplier','CAPA-002','ENIG surface finish shows bare copper spots on 3 of 50 units from ElecParts Co. Lot 2024-Q1-047.'),
    ('NCR-003','O-ring hardness out of specification — SealTech Lot 66','Critical','investigating','Mike Chen','USR-004','PN-00666','2026-03-28',50,'Reject/Scrap','CAPA-003','Shore A hardness measured 62±2 against specification of 70±5. Full lot of 50 kits rejected. SealTech notified.'),
    ('NCR-004','Output shaft surface roughness exceeds Ra 1.6','Major','investigating','John Smith','USR-002','PN-00789','2026-03-30',8,'Under Review','CAPA-004','Surface profilometer measurement: Ra 2.1 on 8 of 25 parts. XYZ Parts setup issue traced to worn grinding wheel.'),
    ('NCR-005','M8 bolt lot failure — torque test','Minor','closed','Admin User','USR-001','PN-00555','2026-03-20',200,'Returned to Supplier','','Grade 8.8 torque spec failure rate 5% on sample of 200. BoltFast Inc. confirmed bad heat treatment batch.'),
    ('NCR-006','Wrong material certificate — gear shaft material','Major','open','Sarah Lee','USR-003','PN-00124','2026-04-03',25,'Hold','','Mill certificate shows 4130 material for lot. Purchase order specified 4140. Full lot on hold pending re-cert.'),
    ('NCR-007','Anodize coating adhesion failure — housing batch','Critical','open','Mike Chen','USR-004','PN-00123','2026-04-04',10,'Reject/Scrap','CAPA-006','Cross-cut adhesion test fails on 10 housing units. Anodize bath temperature controller malfunction suspected.'),
    ('NCR-008','Bearing housing bore diameter undersize','Major','open','John Smith','USR-002','PN-00125','2026-04-18',6,'Rework','CAPA-007','Bearing housing bore measures 50.05-50.06mm vs 50.00+0.02/-0.00. 6 units need rework to bring to print.')
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ NCRs');

  // ── CAPAs ─────────────────────────────────────────────────
  await pool.query(`
    INSERT INTO capas (id,capa_number,title,type,source,severity,ncr_id,owner,owner_id,status,phase,due_date,description,root_cause,corrective_action,preventive_action,containment_action) VALUES
    ('CAPA-001','CAPA-202604-0001','Implement SPC for gear housing OD dimension','Corrective','NCR','Major','NCR-001','John Smith','USR-002','open','Root Cause Analysis','2026-05-01','SPC control charts to prevent housing OD non-conformances from CNC machining operation.','Worn insert tooling not replaced per tool life schedule. Operator bypassed tool life alarm.','Replace worn tooling. Implement mandatory tool life limit and alarm lockout.','Add tool life tracking to MES system. Update setup sheet to include tool change checkpoint.','100% inspection of all housing units from batch. Quarantine 15 non-conforming units.'),
    ('CAPA-002','CAPA-202604-0002','PCB surface finish process control improvement','Preventive','NCR','Minor','NCR-002','Sarah Lee','USR-003','open','Action Planning','2026-04-30','Prevent recurrence of ENIG surface finish defects from PCB supplier.','Chemical bath gold thickness control drift. No automated bath concentration monitoring.','Require supplier to install inline bath analyzer with SPC monitoring. Monthly process audit.','Add PCB finish specification to purchase order terms. Incoming visual inspection sampling plan.','Sort all affected batch units. Quarantine lot 2024-Q1-047.'),
    ('CAPA-003','CAPA-202604-0003','O-ring material change and supplier qualification','Corrective','NCR','Critical','NCR-003','Mike Chen','USR-004','open','Problem Definition','2026-04-20','Prevent O-ring material substitution from SealTech Ltd without engineering notification.','Supplier substituted NBR formulation without change notification. No material verification at incoming.','Change O-ring supplier to certified compound source. Add material certification review to IQC.','Add material change clause to supplier contracts. Incoming dimensional + hardness inspection per lot.','Reject and scrap full lot. Source replacement from backup supplier ThermoSeal.'),
    ('CAPA-004','CAPA-202604-0004','Grinding parameter update for output shaft','Corrective','NCR','Major','NCR-004','John Smith','USR-002','open','Containment Action','2026-04-25','Correct output shaft surface roughness non-conformance from XYZ Parts.','Setup sheet specified outdated grinding wheel speed. Wheel speed too low for new harder steel grade.','Update setup sheets with corrected wheel speed parameters. Mandatory setup sign-off.','Add grinding wheel change log and traceability. Quarterly setup audit at XYZ Parts.','Hold and re-inspect all shafts manufactured in last 30 days.'),
    ('CAPA-005','CAPA-202604-0005','IQC procedure update — material certificate verification','Preventive','NCR','Major','NCR-006','Admin User','USR-001','closed','Closure','2026-04-10','Ensure incoming material certificates are verified against purchase order requirements at receiving.','Receiving procedure did not require material certificate review. Inspector skipped cert check step.','Update IQC-001 procedure. Add mandatory cert check step with department supervisor sign-off.','Annual IQC procedure review. Add cert verification to supplier scorecard.','Added manual cert check for all incoming steel immediately.'),
    ('CAPA-006','CAPA-202604-0006','Anodize bath temperature controller replacement','Corrective','NCR','Critical','NCR-007','Mike Chen','USR-004','open','Problem Definition','2026-05-10','Correct anodize coating adhesion failure caused by temperature controller malfunction.','Anodize bath PID temperature controller drifting after 3 years service. No redundant monitoring.','Replace controller. Install redundant thermocouple with independent monitoring.','Implement annual controller calibration and verification program.','Suspend anodize operation. Quarantine all units from affected run.'),
    ('CAPA-007','CAPA-202604-0007','Bore diameter machining process control','Corrective','NCR','Major','NCR-008','John Smith','USR-002','open','Root Cause Analysis','2026-05-15','Correct bearing housing bore diameter machining deviation at ABC Metals.','Boring bar wore beyond replacement trigger without operator detection.','Replace boring bar. Add 100% in-process gauging after bore operation.','Install SPC chart for bore diameter. Add automatic gauge reject.','Rework 6 non-conforming housings. 100% inspection of remaining stock.')
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ CAPAs');

  // ── CAPA Action Items ──────────────────────────────────────
  await pool.query(`
    INSERT INTO capa_action_items (capa_id,action_type,description,assigned_to,assigned_to_id,due_date,status,completion_notes,completed_at) VALUES
    ('CAPA-001','CONTAINMENT','100% inspection of all housing units from problem batch','John Smith','USR-002','2026-04-10','COMPLETED','All 50 units inspected. 15 quarantined for disposition.','2026-04-09T10:00:00Z'),
    ('CAPA-001','CORRECTIVE','Replace worn CNC tooling in machining center #2','Mike Chen','USR-004','2026-04-20','IN_PROGRESS',null,null),
    ('CAPA-001','PREVENTIVE','Implement SPC tool life tracking and alarm lockout','John Smith','USR-002','2026-05-01','OPEN',null,null),
    ('CAPA-002','CONTAINMENT','Sort and quarantine affected PCB lot 2024-Q1-047','Sarah Lee','USR-003','2026-04-05','COMPLETED',null,'2026-04-04T14:00:00Z'),
    ('CAPA-002','CORRECTIVE','Install inline bath concentration analyzer at supplier','Admin User','USR-001','2026-04-25','OPEN',null,null),
    ('CAPA-003','CONTAINMENT','Reject SealTech lot, source replacement','Mike Chen','USR-004','2026-04-08','COMPLETED','Replacement sourced from ThermoSeal. All units replaced.','2026-04-07T09:00:00Z'),
    ('CAPA-004','CONTAINMENT','Hold and re-inspect shafts — last 30 days','John Smith','USR-002','2026-04-15','COMPLETED','28 units re-inspected. 8 non-conforming sent back for rework.','2026-04-14T11:00:00Z'),
    ('CAPA-004','CORRECTIVE','Update setup sheets with corrected grinding parameters','Sarah Lee','USR-003','2026-04-22','IN_PROGRESS',null,null)
    ON CONFLICT DO NOTHING
  `);
  console.log('  ✓ CAPA action items');

  // ── Projects ──────────────────────────────────────────────
  await pool.query(`
    INSERT INTO projects (id,name,code,type,pm,pm_id,start_date,end_date,progress,status,description,budget,spent,team,phase,milestones,lifecycle_state) VALUES
    ('PRJ-2026-001','Model X Next Generation','MX-NG','New Product Development','John Smith','USR-002','2026-01-01','2026-12-31',35,'on-track','Full redesign of Model X for reduced weight and improved efficiency at competitive cost','850000','297500','["USR-002","USR-003","USR-004","USR-007"]','Detailed Design','[]','In Progress'),
    ('PRJ-2026-002','Q2 Cost Reduction Program','CR-Q2','Cost Reduction','Sarah Lee','USR-003','2026-04-01','2026-06-30',8,'on-track','Material and process cost reduction across top 20 part numbers. Target 12% cost reduction.','120000','9600','["USR-003","USR-005"]','Planning','[]','In Progress'),
    ('PRJ-2026-003','ISO 9001:2015 Recertification 2026','ISO-2026','Compliance','Admin User','USR-001','2026-03-01','2026-08-31',48,'on-track','Annual ISO 9001:2015 quality management system recertification. Internal audits, management review, NB audit.','55000','26400','["USR-001","USR-003","USR-006"]','Internal Audit','[]','In Progress'),
    ('PRJ-2026-004','Motor Mount Weight Reduction','MM-WR','Product Improvement','Mike Chen','USR-004','2026-02-01','2026-05-31',80,'at-risk','FEA-driven topology optimization of PN-00456 motor mount. Target 30% weight reduction at same stiffness.','75000','60000','["USR-004","USR-002"]','Prototype Testing','[]','In Progress'),
    ('PRJ-2026-005','New Production Line Setup — Line B','LINE-B','Capital Project','Priya Nair','USR-007','2026-05-01','2026-10-31',5,'on-track','Setup of second production line to double capacity for Model X. Equipment installation, process validation, operator training.','420000','21000','["USR-007","USR-001","USR-005"]','Planning','[]','Draft')
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ Projects');

  // ── Workflow Templates ────────────────────────────────────
  await pool.query(`
    INSERT INTO workflow_templates (id,name,description,steps,step_defs,is_active,used_by,document_types,is_default) VALUES
    ('WF-001','Standard Document Approval','Two-step review and approval workflow for controlled documents',
     '["Engineering Review","Quality Review","Management Approval"]',
     '[{"stepId":"step_01","stepName":"Engineering Review","stepType":"SEQUENTIAL","assigneeType":"TEAM","assigneeIds":["TEAM-ENG"],"assigneeNames":["Engineering"],"requiredApprovals":1,"dueDateOffsetHours":48,"rejectionBehavior":"RETURN_TO_DRAFT","requireComments":false},{"stepId":"step_02","stepName":"Quality Review","stepType":"SEQUENTIAL","assigneeType":"TEAM","assigneeIds":["TEAM-QA"],"assigneeNames":["Quality"],"requiredApprovals":1,"dueDateOffsetHours":48,"rejectionBehavior":"RETURN_TO_DRAFT","requireComments":true},{"stepId":"step_03","stepName":"Management Approval","stepType":"SEQUENTIAL","assigneeType":"USER","assigneeIds":["USR-001"],"assigneeNames":["Admin User"],"requiredApprovals":1,"dueDateOffsetHours":72,"rejectionBehavior":"RETURN_TO_DRAFT","requireComments":true}]',
     true,'Document Management','["SOP","WI","Specification","Drawing","Report","Manual","Design","ECO"]',true),
    ('WF-002','ECR Processing Workflow','Engineering change request lifecycle from draft to implementation',
     '["Draft","Impact Assessment","CCB Review","Approval","Implementation","Verification","Close"]',
     '[]',true,'Change Management','[]',false),
    ('WF-003','CAPA 8D Process','8-discipline corrective action process workflow',
     '["D1 Team Formation","D2 Problem Description","D3 Containment","D4 Root Cause","D5 Verify Root Cause","D6 Corrective Actions","D7 Preventive Actions","D8 Closure"]',
     '[]',true,'Quality / CAPA','[]',false),
    ('WF-004','Fast-Track Document Approval','Single-reviewer approval for low-risk internal documents',
     '["Review","Approval"]',
     '[{"stepId":"step_01","stepName":"Review & Approval","stepType":"SEQUENTIAL","assigneeType":"USER","assigneeIds":["USR-001"],"assigneeNames":["Admin User"],"requiredApprovals":1,"dueDateOffsetHours":24,"rejectionBehavior":"RETURN_TO_DRAFT","requireComments":false}]',
     true,'Document Management','["Template","Form","Procedure"]',false)
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ Workflow templates');

  // ── Roles ─────────────────────────────────────────────────
  await pool.query(`
    INSERT INTO roles (id,name,code,description,permissions,is_system,is_active) VALUES
    ('ROLE-001','System Administrator','SYSTEM_ADMIN','Full access to all modules and system configuration','{"all":true}',TRUE,TRUE),
    ('ROLE-002','Team Administrator','TEAM_ADMIN','Manage team users, workflows, and most modules','{"documents":true,"users":true,"workflows":true,"quality":true,"capa":true,"approve":true}',TRUE,TRUE),
    ('ROLE-003','Approver','APPROVER','Review and approve documents, changes, and quality records','{"readDocs":true,"editDocs":true,"submitDocs":true,"approve":true}',TRUE,TRUE),
    ('ROLE-004','Editor','EDITOR','Create and edit documents and change records','{"readDocs":true,"editDocs":true,"submitDocs":true}',TRUE,TRUE),
    ('ROLE-005','Contributor','CONTRIBUTOR','Edit assigned items only','{"readDocs":true,"editDocs":"assigned"}',TRUE,TRUE),
    ('ROLE-006','Viewer','VIEWER','Read-only access to released content','{"readDocs":true}',TRUE,TRUE),
    ('ROLE-007','Quality Manager','QUALITY_MANAGER','Full access to quality, NCR, CAPA, and audit','{"readDocs":true,"capa":true,"ncr":true,"quality":true,"viewAudit":true}',TRUE,TRUE),
    ('ROLE-008','CAPA Manager','CAPA_MANAGER','Manage CAPA lifecycle and action items','{"readDocs":true,"capa":true}',TRUE,TRUE),
    ('ROLE-009','Auditor','AUDITOR','Read-only access to audit logs and compliance data','{"readDocs":true,"viewAudit":true}',TRUE,TRUE)
    ON CONFLICT (id) DO NOTHING
  `);
  console.log('  ✓ Roles');

  // ── Teams ─────────────────────────────────────────────────
  await pool.query(`
    INSERT INTO teams (id,name,code,description,type,is_active) VALUES
    ('TEAM-ENG','Engineering','ENG','Design and systems engineering','predefined',true),
    ('TEAM-QA','Quality','QA','Quality assurance, NCR, and compliance','predefined',true),
    ('TEAM-MFG','Manufacturing','MFG','Production and process engineering','predefined',true),
    ('TEAM-SCM','Supply Chain','SCM','Procurement and supplier management','predefined',true),
    ('TEAM-MGT','Management','MGT','Executive and management approvals','predefined',true),
    ('TEAM-PMO','PMO','PMO','Project management office','predefined',true)
    ON CONFLICT (id) DO NOTHING
  `);
  await pool.query(`
    INSERT INTO team_members (team_id,user_id,user_name,role) VALUES
    ('TEAM-ENG','USR-002','John Smith','Leader'),
    ('TEAM-ENG','USR-004','Mike Chen','Editor'),
    ('TEAM-QA','USR-003','Sarah Lee','Leader'),
    ('TEAM-QA','USR-006','David Raj','Contributor'),
    ('TEAM-MFG','USR-004','Mike Chen','Editor'),
    ('TEAM-SCM','USR-005','Lisa Park','Leader'),
    ('TEAM-MGT','USR-001','Admin User','Approver'),
    ('TEAM-PMO','USR-007','Priya Nair','Leader'),
    ('TEAM-QA','USR-008','Tom Wilson','Editor')
    ON CONFLICT (team_id,user_id) DO NOTHING
  `);
  console.log('  ✓ Teams and members');

  await pool.end();
  console.log(`\n✅  ACME seed complete (${TARGET_DB})\n`);
  console.log('  💡 Run POST /api/search/reindex-full to rebuild the search index\n');
}

seed().catch(err => {
  console.error('❌  Seed failed:', err.message);
  process.exit(1);
});
