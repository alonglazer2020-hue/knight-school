// Saved on this device under "sl.*".
export function get(k, d) { try { const v = localStorage.getItem('sl.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }
export function set(k, v) { try { localStorage.setItem('sl.' + k, JSON.stringify(v)); return true; } catch { return false; } }
export function del(k) { try { localStorage.removeItem('sl.' + k); } catch { /* storage blocked */ } }
// Knight School lives on the same address: reuse its chess.com name and Google AI key if they're there (read only).
export function old(k) { try { return JSON.parse(localStorage.getItem('ks.' + k)); } catch { return null; } }
