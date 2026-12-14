// IndexedDB-схема расширения: receipts / items / meta (аналог db.py).
import { LOGIC_VERSION } from "./normalize.js";

const DB_NAME = "x5spend";
const DB_VERSION = 2;

let _db = null;

export async function openDb() {
  if (_db) return _db;
  _db = await new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("receipts")) {
        const s = db.createObjectStore("receipts", { keyPath: "id" });
        s.createIndex("date", "receiptDate");
        s.createIndex("network", "network");
      }
      if (!db.objectStoreNames.contains("items")) {
        const s = db.createObjectStore("items", { autoIncrement: true });
        s.createIndex("receipt", "receiptId");
        s.createIndex("norm", "normName");
        s.createIndex("plu", "plu");
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "k" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _db;
}

export async function getMeta(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction("meta").objectStore("meta").get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function countAll() {
  // только количество чеков: дёшево, не тянет записи и позиции из базы
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction("receipts").objectStore("receipts").count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function wipe() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["receipts", "items", "meta"], "readwrite");
    tx.objectStore("receipts").clear();
    tx.objectStore("items").clear();
    tx.objectStore("meta").clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export { LOGIC_VERSION };
