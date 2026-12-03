
import express from "express";
import { createServer } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import crypto from "crypto";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.use(express.text({ limit: "50mb", type: ["text/*", "application/json"] }));
  const server = createServer(app);
  const wss = new WebSocketServer({ server });
  const PORT = 3000;

  wss.on("error", (err) => {
    console.warn("WebSocketServer warning/error handled:", err?.message || err);
  });

  // Store active sessions
  // Map<sessionId, Set<WebSocket>>
  const sessions = new Map<string, Set<WebSocket>>();
  // Map<WebSocket, { sessionId: string, role: string, nip: string, name: string }>
  const clients = new Map<WebSocket, { sessionId: string, role: string, nip: string, name: string }>();

  wss.on("connection", (ws) => {
    console.log("New WebSocket connection");

    ws.on("error", (err) => {
      console.warn("WebSocket client connection error handled:", err?.message || err);
    });

    ws.on("message", (message) => {
      try {
        const data = JSON.parse(message.toString());
        const { type, sessionId, role, nip, name, payload } = data;

        if (type === "join") {
          console.log(`Client ${name} (${role}) joined session ${sessionId}`);
          if (!sessions.has(sessionId)) {
            sessions.set(sessionId, new Set());
          }
          sessions.get(sessionId)!.add(ws);
          clients.set(ws, { sessionId, role, nip, name });
          
          // Notify others in the session
          broadcastToSession(sessionId, {
            type: "user_joined",
            role,
            nip,
            name
          }, ws);
        }

        if (type === "camera_frame") {
          // Relay camera frame to supervisors in the same session
          broadcastToSession(sessionId, {
            type: "camera_frame",
            nip,
            name,
            frame: payload
          }, ws, "supervisor");
        }

        if (type === "exam_status") {
          // Relay exam status to supervisors
          broadcastToSession(sessionId, {
            type: "exam_status",
            nip,
            name,
            status: payload
          }, ws, "supervisor");
        }

        if (type === "grading_update") {
           // Relay grading update to all supervisors (to sync UI)
           broadcastToSession(sessionId, {
             type: "grading_update",
             payload
           }, ws, "supervisor");
        }

      } catch (e) {
        console.error("Error processing message:", e);
      }
    });

    ws.on("close", () => {
      const clientInfo = clients.get(ws);
      if (clientInfo) {
        const { sessionId, role, nip, name } = clientInfo;
        console.log(`Client ${name} (${role}) left session ${sessionId}`);
        sessions.get(sessionId)?.delete(ws);
        if (sessions.get(sessionId)?.size === 0) {
          sessions.delete(sessionId);
        }
        clients.delete(ws);

        broadcastToSession(sessionId, {
          type: "user_left",
          role,
          nip,
          name
        });
      }
    });
  });

  function broadcastToSession(sessionId: string, data: any, excludeWs?: WebSocket, targetRole?: string) {
    const sessionClients = sessions.get(sessionId);
    if (sessionClients) {
      const message = JSON.stringify(data);
      sessionClients.forEach((client) => {
        if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
          if (!targetRole || clients.get(client)?.role === targetRole) {
            client.send(message);
          }
        }
      });
    }
  }

  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Serve Google Apps Script Code for easy copying in frontend
  app.get("/api/apps-script-code", (req, res) => {
    try {
      const codePath = path.join(process.cwd(), "GoogleAppsScript_Code.js");
      if (fs.existsSync(codePath)) {
        const code = fs.readFileSync(codePath, "utf-8");
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.send(code);
        return;
      }
      res.status(404).send("// GoogleAppsScript_Code.js not found");
    } catch (e: any) {
      res.status(500).send("// Error loading code: " + e.message);
    }
  });

  // Spreadsheet Config Endpoints
  const configPath = path.join(process.cwd(), "spreadsheet-config.json");

  app.get("/api/spreadsheet-config", (req, res) => {
    try {
      if (fs.existsSync(configPath)) {
        const fileContent = fs.readFileSync(configPath, "utf-8");
        const parsed = JSON.parse(fileContent);
        res.json(parsed);
        return;
      }
    } catch (e) {
      console.error("Error reading spreadsheet config file:", e);
    }
    
    // Fallback to default values
    res.json({
      spreadsheetId: process.env.VITE_SPREADSHEET_ID || "1Bh77MMU8d6fgNTKhovLE5MkG0-3CjW9cNXRZl2GyPR4",
      appsScriptUrl: process.env.VITE_APPS_SCRIPT_URL || "https://script.google.com/macros/s/AKfycby8dTUPkAb1f8EeH3DxXjTd9IZ-yAMUWxSfci9ZBLkMf3gxH3as4GlALPtER6JM-BWD/exec",
      driveFolderId: process.env.VITE_DRIVE_FOLDER_ID || "19OkO6ZAMnTXaxy-58ntHRVNI85W-u23O"
    });
  });

  app.post("/api/spreadsheet-config", (req, res) => {
    try {
      const { spreadsheetId, appsScriptUrl, driveFolderId } = req.body;
      const newConfig = {
        spreadsheetId: spreadsheetId || "1Bh77MMU8d6fgNTKhovLE5MkG0-3CjW9cNXRZl2GyPR4",
        appsScriptUrl: appsScriptUrl || "https://script.google.com/macros/s/AKfycby8dTUPkAb1f8EeH3DxXjTd9IZ-yAMUWxSfci9ZBLkMf3gxH3as4GlALPtER6JM-BWD/exec",
        driveFolderId: driveFolderId || "19OkO6ZAMnTXaxy-58ntHRVNI85W-u23O"
      };
      fs.writeFileSync(configPath, JSON.stringify(newConfig, null, 2), "utf-8");
      res.json({ success: true, config: newConfig });
    } catch (e: any) {
      console.error("Error saving spreadsheet config file:", e);
      res.status(500).json({ success: false, error: e.message || String(e) });
    }
  });

  // ============================================================================
  // DEDICATED EVALUASI PPPK AUTHENTICATION & USER DIRECTORY
  // Separate from Portal SDM USERS; syncs PPPK + PNS employees with scrypt hashes
  // ============================================================================
  const pppkStorageDir = path.resolve(process.cwd(), "storage");
  const pppkUsersFile = path.resolve(pppkStorageDir, "pppk-users.json");
  if (!pppkUsersFile.startsWith(pppkStorageDir + path.sep)) {
    throw new Error("Invalid Evaluasi PPPK user storage path.");
  }

  const DEFAULT_PPPK_USER_PASSWORD = (process.env.PPPK_DEFAULT_USER_PASSWORD || "dgip123").trim();
  const PPPK_SESSION_SECRET = process.env.PPPK_SESSION_SECRET || crypto.randomBytes(32).toString("hex");
  const PPPK_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

  interface ServerPppkUser {
    nip: string;
    nama: string;
    jabatan: string;
    unitKerja: string;
    jenisPegawai: string;
    pangkat?: string;
    golRuang?: string;
    foto?: string;
    roleOverride: "AUTO" | "ADMIN" | "PEJABAT_PENILAI" | "PPPK_DINILAI";
    status: "AKTIF" | "NONAKTIF";
    passwordHash: string;
    mustChangePassword: boolean;
    isDefaultPassword: boolean;
    source: "PEGAWAI_SYNC" | "MANUAL";
    passwordChangedAt?: string;
    lastLoginAt?: string;
    createdAt: string;
    updatedAt: string;
    updatedBy?: string;
  }

  interface PppkUsersDiskData {
    users: ServerPppkUser[];
    removedNips: string[];
  }

  const pppkUsersMap = new Map<string, ServerPppkUser>();
  const pppkRemovedNips = new Set<string>();

  const normalizeNipKey = (val: unknown): string => {
    if (typeof val !== "string" && typeof val !== "number") return "";
    const digits = String(val).replace(/\D/g, "");
    return digits || String(val).trim().toLowerCase();
  };

  const hashPassword = (plain: string): string => {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(plain, salt, 64).toString("hex");
    return `${salt}:${derived}`;
  };

  const verifyPassword = (plain: string, storedHash: string): boolean => {
    if (!plain || !storedHash || !storedHash.includes(":")) return false;
    const [salt, expectedHex] = storedHash.split(":");
    if (!salt || !expectedHex) return false;
    try {
      const actualBuf = crypto.scryptSync(plain, salt, 64);
      const expectedBuf = Buffer.from(expectedHex, "hex");
      if (actualBuf.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(actualBuf, expectedBuf);
    } catch {
      return false;
    }
  };

  const sanitizePppkUser = (u: ServerPppkUser) => ({
    nip: u.nip,
    nama: u.nama,
    jabatan: u.jabatan,
    unitKerja: u.unitKerja,
    jenisPegawai: u.jenisPegawai,
    pangkat: u.pangkat || "",
    golRuang: u.golRuang || "",
    foto: u.foto || "",
    roleOverride: u.roleOverride || "AUTO",
    status: u.status || "AKTIF",
    mustChangePassword: Boolean(u.mustChangePassword),
    isDefaultPassword: Boolean(u.isDefaultPassword),
    source: u.source || "PEGAWAI_SYNC",
    passwordChangedAt: u.passwordChangedAt,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    updatedBy: u.updatedBy
  });

  const loadPppkUsersFromDisk = () => {
    try {
      if (!fs.existsSync(pppkStorageDir)) {
        fs.mkdirSync(pppkStorageDir, { recursive: true });
      }
      if (fs.existsSync(pppkUsersFile)) {
        const raw = fs.readFileSync(pppkUsersFile, "utf-8");
        const parsed = JSON.parse(raw) as Partial<PppkUsersDiskData>;
        pppkUsersMap.clear();
        pppkRemovedNips.clear();
        if (Array.isArray(parsed.users)) {
          for (const u of parsed.users) {
            const key = normalizeNipKey(u?.nip);
            if (key && u?.passwordHash) {
              pppkUsersMap.set(key, u);
            }
          }
        }
        if (Array.isArray(parsed.removedNips)) {
          for (const rn of parsed.removedNips) {
            const key = normalizeNipKey(rn);
            if (key) pppkRemovedNips.add(key);
          }
        }
      }
    } catch (err) {
      console.warn("[PPPK Users] Warning reading storage file:", err);
    }
  };

  const savePppkUsersToDisk = () => {
    try {
      if (!fs.existsSync(pppkStorageDir)) {
        fs.mkdirSync(pppkStorageDir, { recursive: true });
      }
      const payload: PppkUsersDiskData = {
        users: Array.from(pppkUsersMap.values()),
        removedNips: Array.from(pppkRemovedNips.values())
      };
      const tmpFile = path.resolve(pppkStorageDir, `pppk-users.${process.pid}.tmp.json`);
      if (!tmpFile.startsWith(pppkStorageDir + path.sep)) return;
      fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), "utf-8");
      fs.renameSync(tmpFile, pppkUsersFile);
    } catch (err) {
      console.error("[PPPK Users] Failed to persist storage file:", err);
    }
  };

  loadPppkUsersFromDisk();

  interface PppkTokenPayload {
    nip: string;
    nama: string;
    isAdmin: boolean;
    isPortalAdmin: boolean;
    portalRole?: string;
    portalRoles?: string[];
    roleOverride?: "AUTO" | "ADMIN" | "PEJABAT_PENILAI" | "PPPK_DINILAI";
    mustChangePassword: boolean;
    authSource: "PPPK_DIRECTORY" | "PORTAL_SDM";
    iat: number;
    exp: number;
  }

  const signPppkToken = (payload: Omit<PppkTokenPayload, "iat" | "exp">): string => {
    const now = Date.now();
    const fullPayload: PppkTokenPayload = {
      ...payload,
      iat: now,
      exp: now + PPPK_TOKEN_TTL_MS
    };
    const encoded = Buffer.from(JSON.stringify(fullPayload), "utf-8").toString("base64url");
    const sig = crypto
      .createHmac("sha256", PPPK_SESSION_SECRET)
      .update(encoded)
      .digest("base64url");
    return `${encoded}.${sig}`;
  };

  const verifyPppkToken = (authHeader?: string): PppkTokenPayload | null => {
    if (!authHeader || typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
      return null;
    }
    const token = authHeader.slice(7).trim();
    const dotIdx = token.indexOf(".");
    if (dotIdx <= 0) return null;
    const encoded = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    if (!encoded || !sig) return null;

    try {
      const expectedSig = crypto
        .createHmac("sha256", PPPK_SESSION_SECRET)
        .update(encoded)
        .digest("base64url");
      const a = Buffer.from(sig, "utf-8");
      const b = Buffer.from(expectedSig, "utf-8");
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

      const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as PppkTokenPayload;
      if (!parsed || !parsed.nip || typeof parsed.exp !== "number" || parsed.exp < Date.now()) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  };

  const requirePppkAuth = (req: express.Request, res: express.Response): PppkTokenPayload | null => {
    const payload = verifyPppkToken(req.headers.authorization);
    if (!payload) {
      res.status(401).json({ success: false, error: "Sesi autentikasi tidak valid atau telah berakhir. Silakan login kembali." });
      return null;
    }
    return payload;
  };

  const requirePppkAdmin = (req: express.Request, res: express.Response): PppkTokenPayload | null => {
    const payload = requirePppkAuth(req, res);
    if (!payload) return null;
    const userEntry = pppkUsersMap.get(normalizeNipKey(payload.nip));
    const isEffectiveAdmin = Boolean(
      payload.isPortalAdmin ||
      payload.isAdmin ||
      (userEntry && userEntry.status === "AKTIF" && userEntry.roleOverride === "ADMIN")
    );
    if (!isEffectiveAdmin) {
      res.status(403).json({ success: false, error: "Akses ditolak. Hanya Administrator SDM atau Editor yang berwenang mengelola pengguna." });
      return null;
    }
    return payload;
  };

  // Cached Google Sheets CSV helpers for server-side Portal Admin & Pegawai lookup
  const getServerSpreadsheetConfig = () => {
    try {
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, "utf-8"));
        if (parsed?.spreadsheetId) return parsed;
      }
    } catch {}
    return {
      spreadsheetId: process.env.VITE_SPREADSHEET_ID || "1Bh77MMU8d6fgNTKhovLE5MkG0-3CjW9cNXRZl2GyPR4",
      appsScriptUrl: process.env.VITE_APPS_SCRIPT_URL || "",
      driveFolderId: process.env.VITE_DRIVE_FOLDER_ID || ""
    };
  };

  const parseCsvMatrix = (csvText: string): string[][] => {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = "";
    let inQuotes = false;

    for (let i = 0; i < csvText.length; i++) {
      const ch = csvText[i];
      const next = csvText[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          currentCell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          currentCell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          currentRow.push(currentCell.trim());
          currentCell = "";
        } else if (ch === "\n") {
          currentRow.push(currentCell.trim());
          if (currentRow.some((c) => c !== "")) rows.push(currentRow);
          currentRow = [];
          currentCell = "";
        } else if (ch !== "\r") {
          currentCell += ch;
        }
      }
    }
    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c !== "")) rows.push(currentRow);
    return rows;
  };

  const sheetCache: Record<string, { fetchedAt: number; rows: any[] }> = {};

  const parsePortalRolesList = (rolesRaw: any, roleRaw: any): string[] => {
    let list: string[] = [];
    if (Array.isArray(rolesRaw)) {
      list = rolesRaw.map((r) => String(r || "").trim()).filter(Boolean);
    } else if (typeof rolesRaw === "string" && rolesRaw.trim()) {
      try {
        const parsed = JSON.parse(rolesRaw);
        if (Array.isArray(parsed)) {
          list = parsed.map((r) => String(r || "").trim()).filter(Boolean);
        }
      } catch {
        list = rolesRaw.split(",").map((r) => r.trim()).filter(Boolean);
      }
    }
    if (roleRaw && typeof roleRaw === "string" && roleRaw.trim() && !list.includes(roleRaw.trim())) {
      list.unshift(roleRaw.trim());
    }
    return list.length > 0 ? Array.from(new Set(list)) : ["Viewer"];
  };

  const isPortalAdminOrEditorRole = (role?: string, roles?: string[]): boolean => {
    const adminKeys = [
      "superadmin",
      "admin sdm",
      "admin",
      "administrator",
      "editor",
      "admin perencanaan & layanan",
      "admin pengelolaan karier",
      "admin pengembangan kompetensi"
    ];
    const all = [...(roles || []), role || ""].map((r) => String(r || "").toLowerCase().trim()).filter(Boolean);
    return all.some((r) => adminKeys.includes(r));
  };

  const fetchPortalSheetRowsServer = async (gid: string, cacheKey: string, bypassCache = false): Promise<any[]> => {
    const cached = sheetCache[cacheKey];
    if (!bypassCache && cached && Date.now() - cached.fetchedAt < 60_000) {
      return cached.rows;
    }
    const { spreadsheetId } = getServerSpreadsheetConfig();
    if (!spreadsheetId) return cached?.rows || [];
    try {
      const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`;
      const resp = await fetch(csvUrl, { redirect: "follow", signal: AbortSignal.timeout(15_000) });
      if (!resp.ok) return cached?.rows || [];
      const text = await resp.text();
      if (!text || text.includes("<!DOCTYPE html>")) return cached?.rows || [];
      const matrix = parseCsvMatrix(text);
      if (matrix.length < 2) return [];
      const headers = matrix[0].map((h) => h.toUpperCase().replace(/[\s_.\-/()]/g, ""));
      const rows = matrix.slice(1).map((cols) => {
        const obj: Record<string, string> = {};
        headers.forEach((h, idx) => {
          if (h && !(h in obj)) obj[h] = cols[idx] || "";
        });
        return obj;
      });
      sheetCache[cacheKey] = { fetchedAt: Date.now(), rows };
      return rows;
    } catch (err) {
      console.warn(`[PPPK Users] Server sheet fetch warning (${cacheKey}):`, err);
      return cached?.rows || [];
    }
  };

  const fetchPortalUsersServer = async (bypassCache = false) => {
    const rows = await fetchPortalSheetRowsServer("1215792031", "PORTAL_USERS", bypassCache);
    return rows.map((r) => {
      const role = r.ROLE || "Viewer";
      const roles = parsePortalRolesList(r.ROLES, role);
      return {
        id: r.ID || "",
        nip: normalizeNipKey(r.NIP || ""),
        rawNip: (r.NIP || "").trim(),
        name: (r.NAME || "").trim(),
        password: (r.PASSWORD || "").trim(),
        role,
        roles,
        foto: r.FOTO || "",
        status: (r.STATUS || "Aktif").trim()
      };
    });
  };

  const fetchPegawaiServer = async (bypassCache = false) => {
    const rows = await fetchPortalSheetRowsServer("1631838106", "PORTAL_PEGAWAI", bypassCache);
    const seen = new Set<string>();
    const list: Array<{
      nip: string;
      nama: string;
      jabatan: string;
      unitKerja: string;
      jenisPegawai: string;
      pangkat: string;
      golRuang: string;
      foto: string;
    }> = [];
    for (const r of rows) {
      const cleanNip = (r.NIP || "").replace(/\D/g, "");
      const nama = (r.NAMA || "").trim();
      if (!cleanNip || cleanNip.length < 4 || !nama || seen.has(cleanNip)) continue;
      seen.add(cleanNip);
      const rawJenis = (r.JENISPEGAWAI || r.KATEGORIPEG || r.STATUSPEGAWAI || r.TYPE || "PNS").trim();
      const rawStatus = (r.STATUS || "").toLowerCase();
      if (rawStatus === "pensiun" || rawStatus === "tidak aktif" || rawStatus === "non aktif" || rawStatus === "non-aktif") {
        continue;
      }
      list.push({
        nip: cleanNip,
        nama,
        jabatan: (r.JABATAN || r.NAMAJABATAN || "-").trim(),
        unitKerja: (r.UNITKERJA || r.SATUANKERJA || r.SATKER || r.DIREKTORAT || "DJKI").trim(),
        jenisPegawai: rawJenis || "PNS",
        pangkat: (r.PANGKAT || "").trim(),
        golRuang: (r.GOLRUANG || r.GOLONGAN || "").trim(),
        foto: (r.FOTO || r.FOTOURL || "").trim()
      });
    }
    return list;
  };

  const syncEmployeesIntoStore = (
    employees: Array<{
      nip?: string;
      nama?: string;
      jabatan?: string;
      unitKerja?: string;
      jenisPegawai?: string;
      pangkat?: string;
      golRuang?: string;
      foto?: string;
    }>,
    actorName = "Sistem"
  ) => {
    const nowIso = new Date().toISOString();
    let addedCount = 0;
    let updatedCount = 0;
    let skippedDeletedCount = 0;
    const defaultHash = hashPassword(DEFAULT_PPPK_USER_PASSWORD);

    for (const emp of employees) {
      const cleanNip = normalizeNipKey(emp?.nip);
      const nama = String(emp?.nama || "").trim();
      if (!cleanNip || cleanNip.length < 4 || !nama || nama === "(NAMA KOSONG)") continue;

      if (pppkRemovedNips.has(cleanNip)) {
        skippedDeletedCount++;
        continue;
      }

      const existing = pppkUsersMap.get(cleanNip);
      if (existing) {
        if (existing.source === "PEGAWAI_SYNC") {
          const nextJabatan = String(emp.jabatan || existing.jabatan || "-").trim();
          const nextUnit = String(emp.unitKerja || existing.unitKerja || "DJKI").trim();
          const nextJenis = String(emp.jenisPegawai || existing.jenisPegawai || "PNS").trim();
          const nextPangkat = String(emp.pangkat || existing.pangkat || "").trim();
          const nextGol = String(emp.golRuang || existing.golRuang || "").trim();
          const nextFoto = String(emp.foto || existing.foto || "").trim();
          if (
            existing.nama !== nama ||
            existing.jabatan !== nextJabatan ||
            existing.unitKerja !== nextUnit ||
            existing.jenisPegawai !== nextJenis
          ) {
            existing.nama = nama;
            existing.jabatan = nextJabatan;
            existing.unitKerja = nextUnit;
            existing.jenisPegawai = nextJenis;
            existing.pangkat = nextPangkat;
            existing.golRuang = nextGol;
            existing.foto = nextFoto;
            existing.updatedAt = nowIso;
            existing.updatedBy = actorName;
            updatedCount++;
          }
        }
      } else {
        pppkUsersMap.set(cleanNip, {
          nip: cleanNip,
          nama,
          jabatan: String(emp.jabatan || "-").trim(),
          unitKerja: String(emp.unitKerja || "DJKI").trim(),
          jenisPegawai: String(emp.jenisPegawai || "PNS").trim(),
          pangkat: String(emp.pangkat || "").trim(),
          golRuang: String(emp.golRuang || "").trim(),
          foto: String(emp.foto || "").trim(),
          roleOverride: "AUTO",
          status: "AKTIF",
          passwordHash: defaultHash,
          mustChangePassword: true,
          isDefaultPassword: true,
          source: "PEGAWAI_SYNC",
          createdAt: nowIso,
          updatedAt: nowIso,
          updatedBy: actorName
        });
        addedCount++;
      }
    }

    if (addedCount > 0 || updatedCount > 0) {
      savePppkUsersToDisk();
    }
    return { addedCount, updatedCount, skippedDeletedCount };
  };

  // 1. Login Endpoint for Evaluasi PPPK
  app.post("/api/pppk/auth/login", async (req, res) => {
    try {
      const identifier = typeof req.body?.identifier === "string" ? req.body.identifier.trim() : "";
      const password = typeof req.body?.password === "string" ? req.body.password.trim() : "";

      if (!identifier || !password) {
        res.status(400).json({ success: false, error: "Silakan masukkan NIP/Username dan kata sandi Anda." });
        return;
      }

      const cleanKey = normalizeNipKey(identifier);
      const rawLower = identifier.toLowerCase();

      // Lookup in Portal SDM USERS (cached) for Portal SDM Admin/Editor verification
      const portalUsers = await fetchPortalUsersServer(false);
      const matchedPortalById = portalUsers.find(
        (u) => (cleanKey && u.nip === cleanKey) || u.rawNip.toLowerCase() === rawLower
      );
      const isValidPortalAdmin = Boolean(
        matchedPortalById &&
        matchedPortalById.status.toLowerCase() !== "nonaktif" &&
        matchedPortalById.password === password &&
        isPortalAdminOrEditorRole(matchedPortalById.role, matchedPortalById.roles)
      );
      const isValidPortalSuperadmin = Boolean(
        isValidPortalAdmin &&
        (matchedPortalById!.role === "Superadmin" || matchedPortalById!.roles.includes("Superadmin"))
      );

      // Lookup in dedicated Evaluasi PPPK User Directory
      let dirEntry = pppkUsersMap.get(cleanKey);
      if (!dirEntry) {
        for (const candidate of pppkUsersMap.values()) {
          if (candidate.nip.toLowerCase() === rawLower) {
            dirEntry = candidate;
            break;
          }
        }
      }

      if (dirEntry) {
        if (dirEntry.status === "NONAKTIF" && !isValidPortalSuperadmin) {
          res.status(403).json({
            success: false,
            error: "Akun Evaluasi PPPK Anda dinonaktifkan. Silakan hubungi Administrator SDM."
          });
          return;
        }

        const dirPassValid = verifyPassword(password, dirEntry.passwordHash);
        if (dirPassValid) {
          dirEntry.lastLoginAt = new Date().toISOString();
          savePppkUsersToDisk();

          const isPortalAdm = Boolean(
            matchedPortalById &&
            matchedPortalById.status.toLowerCase() !== "nonaktif" &&
            isPortalAdminOrEditorRole(matchedPortalById.role, matchedPortalById.roles)
          );
          const isEffectiveAdmin = dirEntry.roleOverride === "ADMIN" || isPortalAdm;
          const token = signPppkToken({
            nip: dirEntry.nip,
            nama: dirEntry.nama,
            isAdmin: isEffectiveAdmin,
            isPortalAdmin: isPortalAdm,
            portalRole: isPortalAdm ? matchedPortalById?.role : undefined,
            portalRoles: isPortalAdm ? matchedPortalById?.roles : undefined,
            roleOverride: dirEntry.roleOverride,
            mustChangePassword: dirEntry.mustChangePassword,
            authSource: "PPPK_DIRECTORY"
          });

          res.json({
            success: true,
            token,
            authSource: "PPPK_DIRECTORY",
            mustChangePassword: dirEntry.mustChangePassword,
            user: sanitizePppkUser(dirEntry),
            portalAdminRole: isPortalAdm ? matchedPortalById?.role : undefined,
            portalAdminRoles: isPortalAdm ? matchedPortalById?.roles : undefined
          });
          return;
        }

        // If Portal SDM Admin/Editor logs in with their Portal SDM password
        if (isValidPortalAdmin && matchedPortalById) {
          const token = signPppkToken({
            nip: matchedPortalById.nip || matchedPortalById.rawNip,
            nama: matchedPortalById.name || dirEntry.nama,
            isAdmin: true,
            isPortalAdmin: true,
            portalRole: matchedPortalById.role,
            portalRoles: matchedPortalById.roles,
            roleOverride: dirEntry.roleOverride,
            mustChangePassword: false,
            authSource: "PORTAL_SDM"
          });
          res.json({
            success: true,
            token,
            authSource: "PORTAL_SDM",
            mustChangePassword: false,
            user: sanitizePppkUser(dirEntry),
            portalUser: {
              id: matchedPortalById.id,
              nip: matchedPortalById.nip || matchedPortalById.rawNip,
              name: matchedPortalById.name,
              role: matchedPortalById.role,
              roles: matchedPortalById.roles,
              foto: matchedPortalById.foto,
              status: matchedPortalById.status
            }
          });
          return;
        }

        res.status(401).json({
          success: false,
          error: dirEntry.isDefaultPassword
            ? "Kata sandi yang Anda masukkan tidak sesuai. Gunakan kata sandi default Anda."
            : "Kata sandi yang Anda masukkan tidak sesuai."
        });
        return;
      }

      // If explicitly removed from Evaluasi PPPK directory
      if (pppkRemovedNips.has(cleanKey)) {
        if (isValidPortalAdmin && matchedPortalById) {
          const token = signPppkToken({
            nip: matchedPortalById.nip || matchedPortalById.rawNip,
            nama: matchedPortalById.name,
            isAdmin: true,
            isPortalAdmin: true,
            portalRole: matchedPortalById.role,
            portalRoles: matchedPortalById.roles,
            mustChangePassword: false,
            authSource: "PORTAL_SDM"
          });
          res.json({
            success: true,
            token,
            authSource: "PORTAL_SDM",
            mustChangePassword: false,
            portalUser: {
              id: matchedPortalById.id,
              nip: matchedPortalById.nip || matchedPortalById.rawNip,
              name: matchedPortalById.name,
              role: matchedPortalById.role,
              roles: matchedPortalById.roles,
              foto: matchedPortalById.foto,
              status: matchedPortalById.status
            }
          });
          return;
        }
        res.status(403).json({
          success: false,
          error: "Akun Evaluasi PPPK Anda telah dihapus atau belum diaktifkan. Silakan hubungi Administrator SDM."
        });
        return;
      }

      // Portal SDM Admin / Editor direct login (even if not in PEGAWAI)
      if (isValidPortalAdmin && matchedPortalById) {
        const token = signPppkToken({
          nip: matchedPortalById.nip || matchedPortalById.rawNip,
          nama: matchedPortalById.name,
          isAdmin: true,
          isPortalAdmin: true,
          portalRole: matchedPortalById.role,
          portalRoles: matchedPortalById.roles,
          mustChangePassword: false,
          authSource: "PORTAL_SDM"
        });
        res.json({
          success: true,
          token,
          authSource: "PORTAL_SDM",
          mustChangePassword: false,
          portalUser: {
            id: matchedPortalById.id,
            nip: matchedPortalById.nip || matchedPortalById.rawNip,
            name: matchedPortalById.name,
            role: matchedPortalById.role,
            roles: matchedPortalById.roles,
            foto: matchedPortalById.foto,
            status: matchedPortalById.status
          }
        });
        return;
      }

      // Auto-onboard employee from PEGAWAI sheet (PPPK + PNS) on first login using default password
      const sheetEmployees = await fetchPegawaiServer(false);
      const matchedPegawai = sheetEmployees.find((p) => p.nip === cleanKey);
      if (matchedPegawai) {
        if (password !== DEFAULT_PPPK_USER_PASSWORD) {
          res.status(401).json({
            success: false,
            error: "Kata sandi tidak sesuai. Untuk login pertama pegawai, masukkan kata sandi default dari Administrator SDM."
          });
          return;
        }
        const nowIso = new Date().toISOString();
        const created: ServerPppkUser = {
          nip: matchedPegawai.nip,
          nama: matchedPegawai.nama,
          jabatan: matchedPegawai.jabatan,
          unitKerja: matchedPegawai.unitKerja,
          jenisPegawai: matchedPegawai.jenisPegawai,
          pangkat: matchedPegawai.pangkat,
          golRuang: matchedPegawai.golRuang,
          foto: matchedPegawai.foto,
          roleOverride: "AUTO",
          status: "AKTIF",
          passwordHash: hashPassword(DEFAULT_PPPK_USER_PASSWORD),
          mustChangePassword: true,
          isDefaultPassword: true,
          source: "PEGAWAI_SYNC",
          lastLoginAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
          updatedBy: "Auto-Sync Login"
        };
        pppkUsersMap.set(created.nip, created);
        savePppkUsersToDisk();

        const token = signPppkToken({
          nip: created.nip,
          nama: created.nama,
          isAdmin: false,
          isPortalAdmin: false,
          roleOverride: "AUTO",
          mustChangePassword: true,
          authSource: "PPPK_DIRECTORY"
        });

        res.json({
          success: true,
          token,
          authSource: "PPPK_DIRECTORY",
          mustChangePassword: true,
          user: sanitizePppkUser(created)
        });
        return;
      }

      // Fallback check: non-admin Portal SDM user
      if (matchedPortalById) {
        if (matchedPortalById.status.toLowerCase() === "nonaktif") {
          res.status(403).json({ success: false, error: "Akun Anda dinonaktifkan. Silakan hubungi Administrator SDM." });
          return;
        }
        if (matchedPortalById.password !== password) {
          res.status(401).json({ success: false, error: "Kata sandi yang Anda masukkan tidak sesuai." });
          return;
        }
        const token = signPppkToken({
          nip: matchedPortalById.nip || matchedPortalById.rawNip,
          nama: matchedPortalById.name,
          isAdmin: false,
          isPortalAdmin: false,
          portalRole: matchedPortalById.role,
          portalRoles: matchedPortalById.roles,
          mustChangePassword: password === DEFAULT_PPPK_USER_PASSWORD,
          authSource: "PORTAL_SDM"
        });
        res.json({
          success: true,
          token,
          authSource: "PORTAL_SDM",
          mustChangePassword: password === DEFAULT_PPPK_USER_PASSWORD,
          portalUser: {
            id: matchedPortalById.id,
            nip: matchedPortalById.nip || matchedPortalById.rawNip,
            name: matchedPortalById.name,
            role: matchedPortalById.role,
            roles: matchedPortalById.roles,
            foto: matchedPortalById.foto,
            status: matchedPortalById.status
          }
        });
        return;
      }

      res.status(401).json({
        success: false,
        error: "NIP atau Username tidak terdaftar dalam sistem Evaluasi PPPK."
      });
    } catch (err: any) {
      console.error("[PPPK Auth] Login error:", err);
      res.status(500).json({ success: false, error: "Terjadi kesalahan server saat memproses login." });
    }
  });

  // 2. Session Check
  app.get("/api/pppk/auth/me", (req, res) => {
    const payload = requirePppkAuth(req, res);
    if (!payload) return;
    const entry = pppkUsersMap.get(normalizeNipKey(payload.nip));
    if (entry && entry.status === "NONAKTIF" && !payload.isPortalAdmin) {
      res.status(403).json({ success: false, error: "Akun Evaluasi PPPK Anda telah dinonaktifkan." });
      return;
    }
    res.json({
      success: true,
      authSource: payload.authSource,
      isAdmin: Boolean(payload.isPortalAdmin || payload.isAdmin || entry?.roleOverride === "ADMIN"),
      mustChangePassword: entry ? entry.mustChangePassword : payload.mustChangePassword,
      user: entry ? sanitizePppkUser(entry) : null
    });
  });

  // 3. Mandatory & Self-Service Change Password
  app.post("/api/pppk/auth/change-password", (req, res) => {
    const payload = requirePppkAuth(req, res);
    if (!payload) return;

    const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword.trim() : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword.trim() : "";
    const confirmPassword = typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword.trim() : "";

    if (!newPassword || newPassword.length < 6) {
      res.status(400).json({ success: false, error: "Kata sandi baru minimal 6 karakter." });
      return;
    }
    if (newPassword.length > 100) {
      res.status(400).json({ success: false, error: "Kata sandi baru maksimal 100 karakter." });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ success: false, error: "Konfirmasi kata sandi baru tidak cocok." });
      return;
    }
    if (newPassword === DEFAULT_PPPK_USER_PASSWORD) {
      res.status(400).json({ success: false, error: "Kata sandi baru tidak boleh sama dengan kata sandi default." });
      return;
    }

    const key = normalizeNipKey(payload.nip);
    let entry = pppkUsersMap.get(key);

    if (!entry) {
      if (payload.authSource === "PORTAL_SDM") {
        res.status(400).json({
          success: false,
          error: "Akun Portal SDM Anda dikelola melalui Pengaturan Portal SDM Utama."
        });
        return;
      }
      res.status(404).json({ success: false, error: "Data pengguna Evaluasi PPPK tidak ditemukan." });
      return;
    }

    if (entry.status === "NONAKTIF") {
      res.status(403).json({ success: false, error: "Akun Evaluasi PPPK Anda sedang dinonaktifkan." });
      return;
    }

    // Require currentPassword if user is doing a voluntary change (not first-login forced change)
    if (!entry.mustChangePassword) {
      if (!currentPassword || !verifyPassword(currentPassword, entry.passwordHash)) {
        res.status(401).json({ success: false, error: "Kata sandi lama yang Anda masukkan tidak sesuai." });
        return;
      }
      if (currentPassword === newPassword) {
        res.status(400).json({ success: false, error: "Kata sandi baru harus berbeda dari kata sandi sebelumnya." });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    entry.passwordHash = hashPassword(newPassword);
    entry.mustChangePassword = false;
    entry.isDefaultPassword = false;
    entry.passwordChangedAt = nowIso;
    entry.updatedAt = nowIso;
    entry.updatedBy = entry.nama;
    savePppkUsersToDisk();

    const freshToken = signPppkToken({
      nip: entry.nip,
      nama: entry.nama,
      isAdmin: Boolean(payload.isPortalAdmin || payload.isAdmin || entry.roleOverride === "ADMIN"),
      isPortalAdmin: payload.isPortalAdmin,
      portalRole: payload.portalRole,
      portalRoles: payload.portalRoles,
      roleOverride: entry.roleOverride,
      mustChangePassword: false,
      authSource: "PPPK_DIRECTORY"
    });

    res.json({
      success: true,
      token: freshToken,
      mustChangePassword: false,
      user: sanitizePppkUser(entry)
    });
  });

  // 4. Admin Evaluasi PPPK User Management Routes
  app.get("/api/pppk/users", async (req, res) => {
    const admin = requirePppkAdmin(req, res);
    if (!admin) return;

    try {
      // Initial auto-sync from Google Sheets PEGAWAI if store is still empty
      if (pppkUsersMap.size === 0) {
        const sheetEmployees = await fetchPegawaiServer(false);
        if (sheetEmployees.length > 0) {
          syncEmployeesIntoStore(sheetEmployees, admin.nama || "Admin SDM");
        }
      }
      const list = Array.from(pppkUsersMap.values())
        .map(sanitizePppkUser)
        .sort((a, b) => a.nama.localeCompare(b.nama, "id"));
      res.json({ success: true, users: list });
    } catch (err: any) {
      console.error("[PPPK Users] List error:", err);
      res.status(500).json({ success: false, error: "Gagal memuat daftar user Evaluasi PPPK." });
    }
  });

  app.post("/api/pppk/users/sync-from-pegawai", async (req, res) => {
    const admin = requirePppkAdmin(req, res);
    if (!admin) return;

    try {
      const clientEmployees = Array.isArray(req.body?.employees) ? req.body.employees : [];
      const sheetEmployees = await fetchPegawaiServer(true);

      // Merge sheetEmployees + clientEmployees (deduplicated by normalized NIP)
      const mergedMap = new Map<string, any>();
      for (const emp of sheetEmployees) {
        const k = normalizeNipKey(emp.nip);
        if (k) mergedMap.set(k, emp);
      }
      for (const emp of clientEmployees) {
        if (!emp || typeof emp !== "object") continue;
        const k = normalizeNipKey(emp.nip);
        if (k && !mergedMap.has(k)) {
          mergedMap.set(k, {
            nip: k,
            nama: typeof emp.nama === "string" ? emp.nama : "",
            jabatan: typeof emp.jabatan === "string" ? emp.jabatan : "-",
            unitKerja: typeof emp.unitKerja === "string" ? emp.unitKerja : "DJKI",
            jenisPegawai: typeof emp.jenisPegawai === "string" ? emp.jenisPegawai : "PNS",
            pangkat: typeof emp.pangkat === "string" ? emp.pangkat : "",
            golRuang: typeof emp.golRuang === "string" ? emp.golRuang : "",
            foto: typeof emp.foto === "string" ? emp.foto : ""
          });
        }
      }

      const summary = syncEmployeesIntoStore(Array.from(mergedMap.values()), admin.nama || "Admin SDM");
      const list = Array.from(pppkUsersMap.values())
        .map(sanitizePppkUser)
        .sort((a, b) => a.nama.localeCompare(b.nama, "id"));

      res.json({
        success: true,
        ...summary,
        users: list
      });
    } catch (err: any) {
      console.error("[PPPK Users] Sync error:", err);
      res.status(500).json({ success: false, error: "Gagal menyinkronkan data pegawai ke daftar user." });
    }
  });

  app.post("/api/pppk/users", (req, res) => {
    const admin = requirePppkAdmin(req, res);
    if (!admin) return;

    const cleanNip = normalizeNipKey(req.body?.nip);
    const nama = typeof req.body?.nama === "string" ? req.body.nama.trim() : "";
    const jabatan = typeof req.body?.jabatan === "string" ? req.body.jabatan.trim() : "-";
    const unitKerja = typeof req.body?.unitKerja === "string" ? req.body.unitKerja.trim() : "DJKI";
    const jenisPegawai = typeof req.body?.jenisPegawai === "string" ? req.body.jenisPegawai.trim() : "PPPK";
    const pangkat = typeof req.body?.pangkat === "string" ? req.body.pangkat.trim() : "";
    const golRuang = typeof req.body?.golRuang === "string" ? req.body.golRuang.trim() : "";
    const roleOverrideRaw = typeof req.body?.roleOverride === "string" ? req.body.roleOverride : "AUTO";
    const allowedRoles = ["AUTO", "ADMIN", "PEJABAT_PENILAI", "PPPK_DINILAI"] as const;
    const roleOverride = (allowedRoles.includes(roleOverrideRaw as any) ? roleOverrideRaw : "AUTO") as ServerPppkUser["roleOverride"];
    const status = req.body?.status === "NONAKTIF" ? "NONAKTIF" : "AKTIF";
    const customPassword = typeof req.body?.password === "string" ? req.body.password.trim() : "";

    if (!cleanNip || cleanNip.length < 4 || !nama) {
      res.status(400).json({ success: false, error: "NIP dan Nama Lengkap wajib diisi." });
      return;
    }
    if (customPassword && customPassword.length < 6) {
      res.status(400).json({ success: false, error: "Kata sandi minimal 6 karakter." });
      return;
    }
    if (pppkUsersMap.has(cleanNip)) {
      res.status(409).json({ success: false, error: `User dengan NIP ${cleanNip} sudah terdaftar.` });
      return;
    }

    const useDefault = !customPassword || customPassword === DEFAULT_PPPK_USER_PASSWORD;
    const mustChange = useDefault
      ? true
      : typeof req.body?.mustChangePassword === "boolean"
      ? req.body.mustChangePassword
      : false;
    const nowIso = new Date().toISOString();

    const newUser: ServerPppkUser = {
      nip: cleanNip,
      nama,
      jabatan: jabatan || "-",
      unitKerja: unitKerja || "DJKI",
      jenisPegawai: jenisPegawai || "PPPK",
      pangkat,
      golRuang,
      roleOverride,
      status,
      passwordHash: hashPassword(useDefault ? DEFAULT_PPPK_USER_PASSWORD : customPassword),
      mustChangePassword: mustChange,
      isDefaultPassword: useDefault,
      source: req.body?.source === "PEGAWAI_SYNC" ? "PEGAWAI_SYNC" : "MANUAL",
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: admin.nama || "Admin SDM"
    };

    pppkRemovedNips.delete(cleanNip);
    pppkUsersMap.set(cleanNip, newUser);
    savePppkUsersToDisk();

    res.json({ success: true, user: sanitizePppkUser(newUser) });
  });

  app.put("/api/pppk/users/:nip", (req, res) => {
    const admin = requirePppkAdmin(req, res);
    if (!admin) return;

    const key = normalizeNipKey(req.params.nip);
    const existing = pppkUsersMap.get(key);
    if (!existing) {
      res.status(404).json({ success: false, error: "User Evaluasi PPPK tidak ditemukan." });
      return;
    }

    const newPassword = typeof req.body?.password === "string" ? req.body.password.trim() : "";
    if (newPassword && newPassword.length < 6) {
      res.status(400).json({ success: false, error: "Kata sandi baru minimal 6 karakter." });
      return;
    }

    const nextStatus = req.body?.status === "NONAKTIF" ? "NONAKTIF" : "AKTIF";
    if (nextStatus === "NONAKTIF" && normalizeNipKey(admin.nip) === key) {
      res.status(400).json({ success: false, error: "Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan." });
      return;
    }

    const allowedRoles = ["AUTO", "ADMIN", "PEJABAT_PENILAI", "PPPK_DINILAI"] as const;
    const roleOverrideRaw = typeof req.body?.roleOverride === "string" ? req.body.roleOverride : existing.roleOverride;
    const roleOverride = (allowedRoles.includes(roleOverrideRaw as any) ? roleOverrideRaw : existing.roleOverride) as ServerPppkUser["roleOverride"];

    if (typeof req.body?.nama === "string" && req.body.nama.trim()) existing.nama = req.body.nama.trim();
    if (typeof req.body?.jabatan === "string") existing.jabatan = req.body.jabatan.trim() || "-";
    if (typeof req.body?.unitKerja === "string") existing.unitKerja = req.body.unitKerja.trim() || "DJKI";
    if (typeof req.body?.jenisPegawai === "string" && req.body.jenisPegawai.trim()) {
      existing.jenisPegawai = req.body.jenisPegawai.trim();
    }
    if (typeof req.body?.pangkat === "string") existing.pangkat = req.body.pangkat.trim();
    if (typeof req.body?.golRuang === "string") existing.golRuang = req.body.golRuang.trim();

    existing.roleOverride = roleOverride;
    existing.status = nextStatus;

    if (newPassword) {
      const isDefault = newPassword === DEFAULT_PPPK_USER_PASSWORD;
      existing.passwordHash = hashPassword(newPassword);
      existing.isDefaultPassword = isDefault;
      existing.mustChangePassword = isDefault
        ? true
        : typeof req.body?.mustChangePassword === "boolean"
        ? req.body.mustChangePassword
        : false;
      existing.passwordChangedAt = new Date().toISOString();
    } else if (typeof req.body?.mustChangePassword === "boolean") {
      existing.mustChangePassword = req.body.mustChangePassword;
    }

    existing.updatedAt = new Date().toISOString();
    existing.updatedBy = admin.nama || "Admin SDM";
    savePppkUsersToDisk();

    res.json({ success: true, user: sanitizePppkUser(existing) });
  });

  app.post("/api/pppk/users/:nip/reset-password", (req, res) => {
    const admin = requirePppkAdmin(req, res);
    if (!admin) return;

    const key = normalizeNipKey(req.params.nip);
    const existing = pppkUsersMap.get(key);
    if (!existing) {
      res.status(404).json({ success: false, error: "User Evaluasi PPPK tidak ditemukan." });
      return;
    }

    existing.passwordHash = hashPassword(DEFAULT_PPPK_USER_PASSWORD);
    existing.mustChangePassword = true;
    existing.isDefaultPassword = true;
    existing.updatedAt = new Date().toISOString();
    existing.updatedBy = admin.nama || "Admin SDM";
    savePppkUsersToDisk();

    res.json({ success: true, user: sanitizePppkUser(existing) });
  });

  app.patch("/api/pppk/users/:nip/status", (req, res) => {
    const admin = requirePppkAdmin(req, res);
    if (!admin) return;

    const key = normalizeNipKey(req.params.nip);
    const existing = pppkUsersMap.get(key);
    if (!existing) {
      res.status(404).json({ success: false, error: "User Evaluasi PPPK tidak ditemukan." });
      return;
    }

    const nextStatus = req.body?.status === "NONAKTIF" ? "NONAKTIF" : "AKTIF";
    if (nextStatus === "NONAKTIF" && normalizeNipKey(admin.nip) === key) {
      res.status(400).json({ success: false, error: "Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang digunakan." });
      return;
    }

    existing.status = nextStatus;
    existing.updatedAt = new Date().toISOString();
    existing.updatedBy = admin.nama || "Admin SDM";
    savePppkUsersToDisk();

    res.json({ success: true, user: sanitizePppkUser(existing) });
  });

  app.delete("/api/pppk/users/:nip", (req, res) => {
    const admin = requirePppkAdmin(req, res);
    if (!admin) return;

    const key = normalizeNipKey(req.params.nip);
    if (!pppkUsersMap.has(key)) {
      res.status(404).json({ success: false, error: "User Evaluasi PPPK tidak ditemukan." });
      return;
    }
    if (normalizeNipKey(admin.nip) === key) {
      res.status(400).json({ success: false, error: "Anda tidak dapat menghapus akun Anda sendiri yang sedang digunakan." });
      return;
    }

    pppkUsersMap.delete(key);
    pppkRemovedNips.add(key);
    savePppkUsersToDisk();

    res.json({ success: true });
  });

  // Server-side SKP Document Parser (handles scanned / image-based PDFs & e-Kinerja SKP exports)
  app.post("/api/pppk/parse-skp", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.status(503).json({
          success: false,
          error: "Layanan pembacaan dokumen SKP berbasis gambar belum dikonfigurasi (GEMINI_API_KEY belum tersedia di server)."
        });
        return;
      }

      const { files, fileName } = req.body as {
        files?: Array<{ mimeType: string; data: string }>;
        fileName?: string;
      };

      if (!Array.isArray(files) || files.length === 0) {
        res.status(400).json({
          success: false,
          error: "Berkas dokumen SKP tidak ditemukan pada permintaan."
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build"
          }
        }
      });

      const promptText = `Analisis dokumen Sasaran Kinerja Pegawai (SKP) / Evaluasi Kinerja / Rekaman Informasi Umpan Balik ASN/PPPK berikut (${fileName || "dokumen SKP"}).
Tugas Anda HANYA mengekstrak daftar butir **Rencana Hasil Kerja (RHK)** pegawai dari bagian **HASIL KERJA** (A. Kinerja Utama maupun B. Kinerja Tambahan bila tidak kosong/"-").

Aturan ketat:
1. HANYA AMBIL RHK PEGAWAI (kolom "RENCANA HASIL KERJA"):
   - Jangan mengambil teks dari kolom "RENCANA HASIL KERJA PIMPINAN YANG DIINTERVENSI" sebagai judul butir RHK pegawai (itu hanyalah RHK atasan yang sering di-merge untuk beberapa RHK pegawai sekaligus).
   - Jangan mengambil bagian "PERILAKU KERJA" (Berorientasi Pelayanan, Akuntabel, Kompeten, Harmonis, Loyal, Adaptif, Kolaboratif).
   - JANGAN mengekstrak nama pejabat penilai, NIP, nama pegawai, jabatan, unit kerja, periode, maupun predikat kinerja.
2. PENANGANAN SEL MERGED (CONTOH: 1 NOMOR MEMILIKI BEBERAPA RHK & SETIAP RHK PUNYA ASPEK KUALITAS + WAKTU):
   - Jika nomor urut "1" di-merge untuk 4 butir Rencana Hasil Kerja yang berbeda, keluarkan ke-4 butir Rencana Hasil Kerja tersebut sebagai 4 entri terpisah di "items" (dengan no urut 1, 2, 3, 4).
   - Jika 1 butir Rencana Hasil Kerja memiliki beberapa sub-baris Aspek (misalnya Kualitas 100% dan Waktu 6 Bulan), GABUNGKAN menjadi 1 entri RHK unik saja! Prioritaskan Target & Realisasi dari aspek Kualitas atau Kuantitas (misalnya targetAngka: 100, satuan: "%", realisasiAngka: 99) sebagai angka utama RHK tersebut.
   - Jangan menduplikasi butir RHK yang sama bila muncul di beberapa tabel/halaman; gabungkan target, realisasi, indikator, dan umpan baliknya menjadi 1 entri unik.
3. FORMAT ANGKA:
   - "100%" -> targetAngka: 100, satuan: "%", targetTeks: "100%".
   - "99%" -> realisasiAngka: 99, realisasiTeks: "99%".
   - Abaikan baris kosong yang hanya berisi tanda "-".`;

      const mediaParts = files
        .filter((f) => f && f.mimeType && f.data)
        .slice(0, 12)
        .map((f) => ({
          inlineData: {
            mimeType: f.mimeType,
            data: f.data
          }
        }));

      const callGenerate = () =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: {
            parts: [...mediaParts, { text: promptText }]
          },
          config: {
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.LOW
            },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                items: {
                  type: Type.ARRAY,
                  description: "Daftar butir Rencana Hasil Kerja (RHK) unik yang digabungkan dari seluruh tabel Hasil Kerja",
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      no: { type: Type.INTEGER, description: "Nomor urut butir RHK" },
                      rhkAtasan: { type: Type.STRING, description: "Rencana Hasil Kerja Atasan/Pimpinan yang Diintervensi" },
                      rencanaHasilKerja: { type: Type.STRING, description: "Deskripsi Rencana Hasil Kerja (RHK) pegawai" },
                      aspek: { type: Type.STRING, description: "Aspek penilaian seperti Kualitas, Kuantitas, atau Waktu" },
                      indikatorKinerja: { type: Type.STRING, description: "Indikator Kinerja Individu" },
                      targetTeks: { type: Type.STRING, description: "Teks target asli di dokumen SKP, misal 100% atau 12 Dokumen" },
                      targetAngka: { type: Type.NUMBER, description: "Nilai numerik dari target" },
                      satuan: { type: Type.STRING, description: "Satuan target, misal %, Dokumen, Berkas, Laporan" },
                      realisasiTeks: { type: Type.STRING, description: "Teks realisasi asli di dokumen SKP" },
                      realisasiAngka: { type: Type.NUMBER, description: "Nilai numerik dari realisasi" },
                      umpanBalik: { type: Type.STRING, description: "Umpan balik berkelanjutan dari pimpinan berdasarkan bukti dukung" }
                    },
                    required: ["rencanaHasilKerja", "targetAngka", "satuan"]
                  }
                }
              },
              required: ["items"]
            }
          }
        });

      let response: any;
      let lastError: any;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          response = await callGenerate();
          break;
        } catch (err: any) {
          lastError = err;
          const code = typeof err?.status === "number" ? err.status : 0;
          const msg = String(err?.message || "");
          const isTransient = code === 503 || code === 429 || msg.includes("503") || msg.includes("UNAVAILABLE") || msg.includes("429");
          if (!isTransient || attempt === 3) {
            throw err;
          }
          await new Promise((r) => setTimeout(r, attempt * 1500));
        }
      }

      if (!response) {
        throw lastError || new Error("Gagal membaca dokumen SKP.");
      }

      const rawJson = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawJson);
      res.json({ success: true, data: parsed });
    } catch (error: any) {
      console.error("Error parsing SKP document via Gemini:", error);
      const status = typeof error?.status === "number" ? error.status : 500;
      const rawMsg = String(error?.message || "");
      const friendlyMsg =
        status === 503 || rawMsg.includes("503") || rawMsg.includes("UNAVAILABLE")
          ? "Layanan pembacaan otomatis dokumen SKP sedang sibuk sementara. Silakan klik Upload SKP kembali dalam beberapa detik, atau lampirkan berkas SKP langsung."
          : rawMsg || "Gagal membaca struktur butir RHK dari dokumen SKP.";
      res.status(status >= 400 && status < 600 ? status : 500).json({
        success: false,
        error: friendlyMsg
      });
    }
  });

  // Generic Proxy Route to bypass CORS and client-side "Failed to fetch"
  app.all("/api/proxy", async (req, res) => {
    const targetUrl = req.query.url as string;
    if (!targetUrl) {
      res.status(400).json({ error: "Missing 'url' query parameter" });
      return;
    }

    // Set 5-minute timeout for this request socket to allow Apps Script execution
    req.setTimeout(300_000);
    res.setTimeout(300_000);

    try {
      const method = (req.method || "GET").toUpperCase();
      const headers: Record<string, string> = {};

      if (req.headers["content-type"]) {
        headers["content-type"] = req.headers["content-type"] as string;
      }
      if (req.headers["accept"]) {
        headers["accept"] = req.headers["accept"] as string;
      }

      let bodyData: any = undefined;
      if (method !== "GET" && method !== "HEAD") {
        if (typeof req.body === "object" && Object.keys(req.body).length > 0) {
          bodyData = JSON.stringify(req.body);
          if (!headers["content-type"]) {
            headers["content-type"] = "application/json";
          }
        } else if (req.body) {
          bodyData = req.body;
        }
      }

      const buildOptions = () => ({
        method,
        headers,
        body: bodyData,
        redirect: "follow" as const,
        signal: AbortSignal.timeout(300_000)
      });

      let response: Response;
      try {
        response = await fetch(targetUrl, buildOptions());
      } catch (firstErr: any) {
        // If transient timeout or socket reset occurs, retry once after a short wait
        console.warn(`[Proxy Warning] First attempt failed for ${targetUrl}: ${firstErr?.message}. Retrying once...`);
        await new Promise(r => setTimeout(r, 1200));
        response = await fetch(targetUrl, buildOptions());
      }

      const responseContentType = response.headers.get("content-type") || "text/plain";
      res.setHeader("Content-Type", responseContentType);

      if (responseContentType.includes("json")) {
        const json = await response.json();
        res.json(json);
      } else {
        const text = await response.text();
        res.send(text);
      }
    } catch (error: any) {
      const isTimeout = error?.name === 'HeadersTimeoutError' || 
                        error?.name === 'TimeoutError' || 
                        error?.message?.includes('timeout') || 
                        error?.message?.includes('Timeout');
      console.error(`[Proxy Error] ${isTimeout ? 'Timeout' : 'Failure'} for URL: ${targetUrl}`, error);
      res.status(isTimeout ? 504 : 502).json({ 
        error: isTimeout ? "Gateway Timeout: Google Apps Script took too long to respond." : "Failed to fetch via proxy", 
        details: error?.message || String(error) 
      });
    }
  });

  // Static / Vite middleware setup
  if (process.env.NODE_ENV !== "production") {
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: false
      },
      appType: "spa",
    });

    vitePromise.catch((err) => {
      console.error("Failed to initialize Vite dev server:", err);
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*all", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  server.on("error", (err: any) => {
    console.error("HTTP/WebSocket server error:", err?.message || err);
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Fatal error starting server:", err);
  process.exit(1);
});
