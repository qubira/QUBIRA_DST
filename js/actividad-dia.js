/* Ventana flotante: todo lo que hizo un usuario en un día (hora de Lima).
   Sesiones e intentos de acceso, ubicaciones, módulos, cada acción registrada
   en la auditoría, documentos que firmó y si sigue conectado ahora. */
import { Store } from './storage.js';
import { escapeHtml } from './utils.js';
import { openModal } from './ui.js';

// Si el navegador aún tiene un storage.js anterior sin este método, se consulta directo con el mismo token
async function cargar(usuarioId, fecha) {
  if (Store.getActividadDia) return Store.getActividadDia(usuarioId, fecha);
  const base = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://localhost:4000' : 'https://api-qubira.onrender.com';
  const r = await fetch(`${base}/api/security/actividad-dia?usuario_id=${encodeURIComponent(usuarioId)}&fecha=${encodeURIComponent(fecha)}`,
    { headers: { Authorization: 'Bearer ' + (localStorage.getItem('dst_token') || '') } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ('Error ' + r.status));
  return j;
}

const esc = v => escapeHtml(v == null ? '' : String(v));
const hora = iso => iso ? new Date(iso).toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : '—';
const fechaLarga = f => new Date(f + 'T12:00:00-05:00').toLocaleDateString('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const diaLima = iso => new Date(iso || Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
const ACCION_DOC = { CREA: 'Elaboró', REVISA: 'Revisó', APRUEBA: 'Aprobó', OBSERVA: 'Observó', RECHAZA: 'Rechazó', ARCHIVA: 'Archivó', ANULA: 'Anuló', EDITA: 'Editó' };
const COLOR_TIPO = { view: '#64748b', create: '#047857', update: '#1d4ed8', delete: '#b91c1c', login: '#7c3aed', logout: '#7c3aed', access_denied: '#b91c1c', DOC_DESCARGAR: '#b45309', DOC_IMPRIMIR: '#b45309' };

const CSS = `
.qad{display:grid;gap:14px;font-size:13px;color:var(--text)}
.qad-cab{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
.qad-quien{display:flex;gap:12px;align-items:center;min-width:0}
.qad-av{width:44px;height:44px;border-radius:50%;background:#fee2e2;color:#b91c1c;display:grid;place-items:center;font-weight:700;flex:none}
.qad-quien b{font-size:15px}.qad-quien small{display:block;color:var(--text-muted)}
.qad-dia{display:flex;gap:6px;align-items:center}
.qad-dia input{padding:6px 8px;border:1px solid var(--border,#e2e8f0);border-radius:8px;font:inherit}
.qad-ahora{border-radius:10px;padding:10px 12px;border:1px solid #bbf7d0;background:#f0fdf4;color:#14532d}
.qad-ahora.off{border-color:#e2e8f0;background:#f8fafc;color:#334155}
.qad-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
.qad-kpi{border:1px solid var(--border,#e2e8f0);border-radius:10px;padding:8px 10px}
.qad-kpi b{display:block;font-size:18px}.qad-kpi span{font-size:11px;color:var(--text-muted);text-transform:uppercase;letter-spacing:.03em}
.qad-kpi.mal b{color:#b91c1c}
.qad-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:14px}
@media (max-width:900px){.qad-grid{grid-template-columns:1fr}}
.qad-caja{border:1px solid var(--border,#e2e8f0);border-radius:10px;padding:10px 12px;display:grid;gap:8px;align-content:start}
.qad-caja h4{margin:0;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted)}
.qad-mod{display:grid;gap:3px}.qad-mod div{display:flex;justify-content:space-between;gap:8px}
.qad-barra{height:6px;border-radius:4px;background:#eef2ff;overflow:hidden}.qad-barra i{display:block;height:100%;background:#6366f1}
.qad-lista{display:grid;gap:6px;margin:0;padding:0;list-style:none}
.qad-lista li{display:grid;gap:2px;padding-bottom:6px;border-bottom:1px dashed var(--border,#e2e8f0)}
.qad-lista li:last-child{border-bottom:0}
.qad-mut{color:var(--text-muted);font-size:12px}
.qad-filtros{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.qad-filtros select,.qad-filtros input{padding:5px 8px;border:1px solid var(--border,#e2e8f0);border-radius:8px;font:inherit}
.qad-filtros label{display:flex;gap:4px;align-items:center;font-size:12px}
.qad-tl{max-height:46vh;overflow:auto;border:1px solid var(--border,#e2e8f0);border-radius:10px}
.qad-tl table{width:100%;border-collapse:collapse}
.qad-tl th{position:sticky;top:0;background:#f8fafc;text-align:left;font-size:11px;text-transform:uppercase;color:var(--text-muted);padding:6px 8px}
.qad-tl td{padding:6px 8px;border-top:1px solid #f1f5f9;vertical-align:top}
.qad-tag{display:inline-block;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:600;background:#f1f5f9}
.qad-cod{font-family:ui-monospace,monospace;font-size:11px;background:#f1f5f9;border-radius:4px;padding:0 4px}
.qad-alerta{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;border-radius:10px;padding:10px 12px;border:1px solid #fecaca;background:#fef2f2;color:#7f1d1d}
.qad-alerta.rec{border-color:#bbf7d0;background:#f0fdf4;color:#14532d}
.qad-alerta span{flex:1;min-width:240px}
.qad-ok{background:#16a34a;color:#fff;border:1px solid #16a34a}.qad-ok:hover{background:#15803d}
.qad-antes summary{cursor:pointer;color:#92400e}
.modal--xl{max-width:1180px;width:96vw}
`;

export async function abrirActividadDia(usuarioId, fechaIso, nombre, opciones = {}) {
  if (!document.getElementById('qad-css')) {
    const st = document.createElement('style'); st.id = 'qad-css'; st.textContent = CSS; document.head.appendChild(st);
  }
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(fechaIso || '') ? fechaIso : diaLima(fechaIso);
  const modal = openModal({ title: `🕵️ Actividad del día — ${esc(nombre || 'usuario')}`, size: 'xl', bodyHtml: '<div class="qad"><p class="qad-mut">Reuniendo sesiones, auditoría y documentos…</p></div>' });
  const cuerpo = modal.querySelector('.modal__body');
  let datos;
  try { datos = await cargar(usuarioId, fecha); }
  catch (e) { cuerpo.innerHTML = `<p style="color:var(--danger)">No se pudo cargar la actividad: ${esc(e.message)}</p>`; return; }
  pintar(cuerpo, datos, usuarioId, opciones);
}

function pintar(cuerpo, d, usuarioId, opciones = {}) {
  const u = d.usuario || {}, r = d.resumen || {}, ah = d.ahora || {};
  const ini = (u.nombre_completo || u.username || '?').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase();
  const maxMod = Math.max(1, ...(d.modulos || []).map(m => m.total));
  const ua = s => (s || '').split(' ')[0] || 'Navegador';
  const ult = ah.ultima_accion;
  const ahoraTxt = ah.en_linea
    ? `🟢 <b>En línea ahora.</b> Última acción hace ${ah.minutos_desde_ultima} min: ${esc(ult.verbo)} ${esc(ult.recurso || '')} en <b>${esc(ult.modulo)}</b>${ult.codigo ? ` (${esc(ult.codigo)})` : ''}.`
    : ah.sesiones_activas
      ? `🟡 Tiene ${ah.sesiones_activas} sesión(es) abierta(s), sin actividad reciente${ah.minutos_desde_ultima != null ? ` (última acción registrada hace ${formatoMin(ah.minutos_desde_ultima)})` : ''}.`
      : `⚪ Sin sesión activa en este momento${ult ? `. Su última acción de este día fue a las ${hora(ult.hora)}` : ''}.`;

  cuerpo.innerHTML = `<div class="qad">
    <div class="qad-cab">
      <div class="qad-quien"><span class="qad-av">${esc(ini)}</span><div><b>${esc(u.nombre_completo || u.username)}</b>
        <small>@${esc(u.username)} · ${esc(u.cargo || 'Sin cargo')} · ${esc(u.area || 'Sin área')}${u.estado && u.estado !== 'activo' ? ` · <b style="color:#b91c1c">${esc(u.estado)}</b>` : ''}</small></div></div>
      <div class="qad-dia"><button type="button" class="btn btn-sm btn-secondary" id="qad-expediente" title="Historial general del colaborador">📂 Expediente completo</button><label class="qad-mut" for="qad-fecha">Día</label><input type="date" id="qad-fecha" value="${esc(d.fecha)}" max="${esc(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' }))}"></div>
    </div>
    <p class="qad-mut" style="margin:-6px 0 0">${esc(fechaLarga(d.fecha).replace(/^./, c => c.toUpperCase()))} · de ${hora(r.primera)} a ${hora(r.ultima)}</p>
    ${opciones.alerta ? (opciones.alerta.reconocida
      ? `<div class="qad-alerta rec"><span>✓ <b>Movimiento reconocido</b> (fue alerta grave, +${Number(opciones.alerta.distancia || 0).toFixed(1)} km): ${esc(opciones.alerta.reconocida.clasificacion)} — ${esc(opciones.alerta.reconocida.motivo)}</span></div>`
      : `<div class="qad-alerta"><span>🚨 <b>Alerta sin revisar:</b> inicio de sesión a +${Number(opciones.alerta.distancia || 0).toFixed(1)} km del perímetro. Si con esta actividad confirmas que fue un movimiento legítimo, reconócelo: pasa al historial y deja de contar como alerta.</span><button type="button" class="btn btn-sm qad-ok" id="qad-reconocer">✓ Reconocer movimiento</button></div>`) : ''}
    <div class="qad-ahora ${ah.en_linea ? '' : 'off'}" role="status">${ahoraTxt}</div>
    ${(d.historial_alertas || []).length ? `<details class="qad-caja qad-antes"><summary><b>Antecedentes:</b> ${d.historial_alertas.length} alerta(s) grave(s) reconocida(s) anteriormente</summary><ul class="qad-lista" style="margin-top:8px">
      ${d.historial_alertas.map(h => `<li><span><b>${esc(new Date(h.created_at).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' }))}</b> · ${esc(h.clasificacion)}</span><span class="qad-mut">${esc(h.motivo)}${h.address ? ' · 📍 ' + esc(h.address) : ''} — reconocido por ${esc(h.reconocido_por || 'DST')}</span></li>`).join('')}
    </ul></details>` : ''}
    <div class="qad-kpis">
      <div class="qad-kpi"><b>${(d.sesiones || []).length || (d.ubicaciones || []).length}</b><span>Inicios de sesión</span></div>
      <div class="qad-kpi"><b>${r.total || 0}</b><span>Acciones registradas</span></div>
      <div class="qad-kpi"><b>${r.cambios || 0}</b><span>Cambios (crear/editar/borrar)</span></div>
      <div class="qad-kpi"><b>${(d.documentos || []).length}</b><span>Firmas en documentos</span></div>
      <div class="qad-kpi ${r.descargas ? 'mal' : ''}"><b>${r.descargas || 0}</b><span>Descargas / impresiones</span></div>
      <div class="qad-kpi ${r.denegados ? 'mal' : ''}"><b>${r.denegados || 0}</b><span>Accesos denegados</span></div>
      <div class="qad-kpi ${r.intentos_fallidos ? 'mal' : ''}"><b>${r.intentos_fallidos || 0}</b><span>Intentos fallidos</span></div>
      <div class="qad-kpi"><b>${(r.ips || []).length}</b><span>IPs distintas</span></div>
    </div>
    <div class="qad-grid">
      <div style="display:grid;gap:14px;align-content:start">
        <section class="qad-caja"><h4>Módulos que usó</h4>
          ${(d.modulos || []).map(m => `<div class="qad-mod"><div><b>${esc(m.modulo)}</b><span class="qad-mut">${m.total} acciones · ${m.cambios} cambios · ${hora(m.primera).slice(0, 5)}–${hora(m.ultima).slice(0, 5)}</span></div><div class="qad-barra"><i style="width:${Math.round(m.total / maxMod * 100)}%"></i></div></div>`).join('') || '<p class="qad-mut">Sin actividad registrada en la auditoría.</p>'}
        </section>
        <section class="qad-caja"><h4>Sesiones y ubicaciones</h4><ul class="qad-lista">
          ${(d.ubicaciones || []).map(x => `<li><span><b>${hora(x.created_at)}</b> · ${esc(x.ip_address || '—')} · ${esc(ua(x.user_agent))}</span><span class="qad-mut">📍 ${Number(x.latitude).toFixed(5)}, ${Number(x.longitude).toFixed(5)}${x.accuracy ? ` (±${Math.round(x.accuracy)} m)` : ''}${x.address ? ' · ' + esc(x.address) : ''}</span></li>`).join('')}
          ${(d.sesiones || []).map(x => `<li><span><b>${hora(x.created_at)}</b> · sesión ${x.activa ? '<b style="color:#047857">abierta</b>' : 'cerrada/vencida'} · ${esc(x.ip_address || '—')}</span><span class="qad-mut">Vence ${hora(x.expires_at)}${x.location_address ? ' · ' + esc(x.location_address) : ''}</span></li>`).join('')}
          ${(d.intentos || []).filter(x => !x.success).map(x => `<li><span style="color:#b91c1c"><b>${hora(x.created_at)}</b> · intento fallido desde ${esc(x.ip || '—')}</span></li>`).join('')}
          ${!(d.ubicaciones || []).length && !(d.sesiones || []).length && !(d.intentos || []).length ? '<li class="qad-mut">Sin registros de acceso ese día.</li>' : ''}
        </ul></section>
        <section class="qad-caja"><h4>Documentos que firmó</h4><ul class="qad-lista">
          ${(d.documentos || []).map(x => `<li><span><b>${hora(x.created_at)}</b> · ${esc(ACCION_DOC[x.accion] || x.accion)} <span class="qad-cod">${esc(x.codigo || '')}</span> como ${esc(x.area)}</span><span class="qad-mut">${esc(x.titulo || '')}${x.comentario ? ' — “' + esc(x.comentario) + '”' : ''}</span></li>`).join('') || '<li class="qad-mut">Ninguno.</li>'}
        </ul></section>
      </div>
      <section class="qad-caja"><h4>Línea de tiempo de acciones</h4>
        <div class="qad-filtros">
          <select id="qad-mod" aria-label="Módulo"><option value="">Todos los módulos</option>${(d.modulos || []).map(m => `<option>${esc(m.modulo)}</option>`).join('')}</select>
          <label><input type="checkbox" id="qad-cambios"> Solo cambios</label>
          <label><input type="checkbox" id="qad-agrupar" checked> Agrupar consultas repetidas</label>
          <input type="search" id="qad-q" placeholder="Buscar…" aria-label="Buscar en acciones" style="flex:1;min-width:120px">
        </div>
        <div class="qad-tl"><table><thead><tr><th>Hora</th><th>Módulo</th><th>Acción</th><th>Detalle</th><th>IP</th></tr></thead><tbody id="qad-filas"></tbody></table></div>
        <p class="qad-mut" id="qad-cuenta"></p>
      </section>
    </div>
    <p class="qad-mut" style="margin:0">Fuente: auditoría corporativa (audit.logs), ubicaciones y sesiones de inicio, intentos de acceso y registro central de documentos. Esta consulta queda registrada en la auditoría.</p>
  </div>`;

  const filas = cuerpo.querySelector('#qad-filas');
  const pintarFilas = () => {
    const mod = cuerpo.querySelector('#qad-mod').value;
    const soloCambios = cuerpo.querySelector('#qad-cambios').checked;
    const agrupar = cuerpo.querySelector('#qad-agrupar').checked;
    const q = cuerpo.querySelector('#qad-q').value.trim().toLowerCase();
    let ev = (d.eventos || []).filter(e => (!mod || e.modulo === mod) && (!soloCambios || e.metodo !== 'GET'));
    if (q) ev = ev.filter(e => [e.modulo, e.verbo, e.recurso, e.codigo, e.detalle, e.ip].join(' ').toLowerCase().includes(q));
    const grupos = [];
    for (const e of ev) {
      const g = grupos[grupos.length - 1];
      if (agrupar && g && e.metodo === 'GET' && g.e.metodo === 'GET' && g.e.modulo === e.modulo && g.e.recurso === e.recurso) { g.n++; g.fin = e.hora; continue; }
      grupos.push({ e, n: 1, fin: e.hora });
    }
    const vista = grupos.slice().reverse(); // lo más reciente arriba
    filas.innerHTML = vista.slice(0, 800).map(({ e, n, fin }) => `<tr>
      <td style="white-space:nowrap">${hora(e.hora)}${n > 1 ? `<div class="qad-mut">→ ${hora(fin)}</div>` : ''}</td>
      <td><span class="qad-tag">${esc(e.modulo)}</span></td>
      <td><b style="color:${COLOR_TIPO[e.tipo] || '#334155'}">${esc(e.verbo)}</b> ${esc(e.recurso || '')}${n > 1 ? ` <span class="qad-mut">×${n}</span>` : ''}${e.estado_http >= 400 ? ` <span class="qad-tag" style="background:#fee2e2;color:#b91c1c">${e.estado_http}</span>` : ''}</td>
      <td>${e.codigo ? `<span class="qad-cod">${esc(e.codigo)}</span> ` : ''}${esc(e.detalle || '')}</td>
      <td class="qad-mut" style="white-space:nowrap">${esc(e.ip || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="qad-mut" style="padding:14px">Sin acciones con estos filtros.</td></tr>';
    cuerpo.querySelector('#qad-cuenta').textContent = `${ev.length} acciones${agrupar && grupos.length !== ev.length ? ` en ${grupos.length} filas` : ''}${vista.length > 800 ? ' · se muestran las 800 más recientes' : ''}.`;
  };
  ['#qad-mod', '#qad-cambios', '#qad-agrupar'].forEach(s => cuerpo.querySelector(s).addEventListener('change', pintarFilas));
  cuerpo.querySelector('#qad-q').addEventListener('input', pintarFilas);
  cuerpo.querySelector('#qad-expediente')?.addEventListener('click', () => {
    document.querySelector('#modal-overlay [data-close]')?.click();
    if (window.abrirExpediente) window.abrirExpediente(usuarioId);
  });
  cuerpo.querySelector('#qad-reconocer')?.addEventListener('click', () => opciones.onReconocer && opciones.onReconocer());
  cuerpo.querySelector('#qad-fecha').addEventListener('change', async ev => {
    const f = ev.target.value; if (!f) return;
    cuerpo.querySelector('.qad-ahora').textContent = 'Cargando el día elegido…';
    try { pintar(cuerpo, await cargar(usuarioId, f), usuarioId, f === d.fecha ? opciones : { ...opciones, alerta: null }); }
    catch (e) { cuerpo.querySelector('.qad-ahora').textContent = 'No se pudo cargar: ' + e.message; }
  });
  pintarFilas();
}

function formatoMin(m) {
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 1440)} días`;
}
