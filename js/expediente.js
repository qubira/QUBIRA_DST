/* Expediente del usuario: historial general de una cuenta en un periodo.
   Perfil y estado, alertas perimetrales (sin revisar y reconocidas), actividad
   por día (calendario), módulos, IPs, accesos, eventos de seguridad, sesiones y
   documentos firmados. Cada día abre la ventana «Actividad del día». */
import { Store } from './storage.js';
import { escapeHtml, formatDateTime } from './utils.js';
import { toast } from './ui.js';
import { abrirActividadDia, diaLima } from './actividad-dia.js?v=3';
import { promptReconocerAlerta } from './alertas-perimetrales.js?v=20261205d';

const esc = v => escapeHtml(v == null ? '' : String(v));
const hora = iso => iso ? new Date(iso).toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
const fechaCorta = f => new Date(f + 'T12:00:00-05:00').toLocaleDateString('es-PE', { timeZone: 'America/Lima', weekday: 'short', day: '2-digit', month: 'short' });
const ACCION_DOC = { CREA: 'Elaboró', REVISA: 'Revisó', APRUEBA: 'Aprobó', OBSERVA: 'Observó', RECHAZA: 'Rechazó', ARCHIVA: 'Archivó', ANULA: 'Anuló', EDITA: 'Editó' };

let _uid = null, _dias = 90, _datos = null, _tab = 'resumen', _busca = null;

const CSS = `
.qex{display:grid;gap:14px}
.qex-buscar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;background:#fff;border:1px solid var(--border);border-radius:12px;padding:12px 14px}
.qex-buscar .qex-campo{position:relative;flex:1;min-width:240px}
.qex-buscar input,.qex-buscar select{width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:9px;font:inherit}
.qex-buscar select{width:auto}
.qex-res{position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:30;background:#fff;border:1px solid var(--border);border-radius:10px;box-shadow:0 12px 30px rgba(15,23,42,.12);max-height:320px;overflow:auto}
.qex-res button{display:flex;width:100%;gap:10px;align-items:center;padding:8px 12px;border:0;background:none;text-align:left;cursor:pointer;font:inherit}
.qex-res button:hover,.qex-res button:focus{background:#eef2ff;outline:none}
.qex-res small{color:var(--text-muted)}
.qex-cab{display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between;background:#fff;border:1px solid var(--border);border-left:4px solid var(--primary);border-radius:12px;padding:14px 16px}
.qex-quien{display:flex;gap:14px;align-items:center;min-width:0}
.qex-av{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:17px;background:#eef2ff;color:#4338ca;flex:none}
.qex-quien h2{margin:0;font-size:18px}.qex-quien p{margin:2px 0 0;color:var(--text-muted);font-size:12.5px}
.qex-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.qex-chip{font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px;background:#f1f5f9;color:#475569}
.qex-chip.ok{background:#dcfce7;color:#15803d}.qex-chip.mal{background:#fee2e2;color:#b91c1c}.qex-chip.av{background:#fef3c7;color:#92400e}
.qex-acc{display:flex;flex-wrap:wrap;gap:6px}
.qex-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
.qex-kpi{background:#fff;border:1px solid var(--border);border-radius:12px;padding:10px 12px}
.qex-kpi b{display:block;font-size:20px}.qex-kpi span{font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);font-weight:600}
.qex-kpi.mal b{color:#b91c1c}.qex-kpi.av b{color:#b45309}
.qex-tabs{display:flex;gap:4px;flex-wrap:wrap;background:#fff;border:1px solid var(--border);border-radius:12px;padding:5px}
.qex-tabs button{border:0;background:none;padding:8px 14px;border-radius:8px;font:inherit;font-weight:600;color:#475569;cursor:pointer}
.qex-tabs button[aria-selected=true]{background:#eef2ff;color:#4338ca}
.qex-tabs .n{display:inline-block;margin-left:4px;font-size:10.5px;padding:0 6px;border-radius:999px;background:#e2e8f0}
.qex-tabs .n.mal{background:#dc2626;color:#fff}
.qex-panel{background:#fff;border:1px solid var(--border);border-radius:12px;padding:14px 16px}
.qex-dos{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px}
.qex-dos>*,.qex-col{min-width:0}
.qex-col{display:grid;gap:16px;align-content:start;grid-template-columns:minmax(0,1fr)}
.qex-panel{min-width:0}
@media (max-width:1000px){.qex-dos{grid-template-columns:1fr}}
.qex-panel h3{margin:0 0 10px;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted)}
.qex-cal{--c:14px;display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,var(--c));grid-auto-columns:var(--c);gap:3px;overflow-x:auto;padding-bottom:6px;max-width:100%}
.qex-cal.largo{--c:11px;gap:2px}
.qex-cal i{width:var(--c);height:var(--c);border-radius:3px;background:#f1f5f9;display:block}
.qex-cal button{width:var(--c);height:var(--c);border-radius:3px;border:0;padding:0;cursor:pointer}
.qex-cal button:focus-visible{outline:2px solid #4338ca;outline-offset:1px}
.qex-leyenda{display:flex;gap:4px;align-items:center;font-size:11px;color:var(--text-muted);margin-top:6px}
.qex-leyenda i{width:11px;height:11px;border-radius:2px;display:inline-block}
.qex-mod{display:grid;gap:3px;margin-bottom:8px}.qex-mod div{display:flex;justify-content:space-between;gap:8px;font-size:12.5px}
.qex-barra{height:6px;border-radius:4px;background:#eef2ff;overflow:hidden}.qex-barra i{display:block;height:100%;background:#6366f1}
.qex-tabla{width:100%;border-collapse:collapse;font-size:12.5px}
.qex-tabla th{text-align:left;font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);padding:7px 8px;background:#f8fafc;position:sticky;top:0}
.qex-tabla td{padding:7px 8px;border-top:1px solid #f1f5f9;vertical-align:top}
.qex-scroll{max-height:460px;overflow:auto;border:1px solid #f1f5f9;border-radius:10px}
.qex-mut{color:var(--text-muted);font-size:12px}
.qex-mono{font-family:ui-monospace,monospace;font-size:12px}
.qex-al{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px 14px;align-items:center;padding:10px 12px;border:1px solid #fecaca;border-left:4px solid #dc2626;border-radius:10px;background:#fff5f5;margin-bottom:8px}
.qex-al.rec{border-color:#bbf7d0;border-left-color:#16a34a;background:#f0fdf4}
.qex-al .tag{font-size:11px;font-weight:800;padding:2px 8px;border-radius:999px;background:#fee2e2;color:#b91c1c;white-space:nowrap}
.qex-al.rec .tag{background:#dcfce7;color:#15803d}
.qex-al .acc{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.qex-ok{background:#16a34a;color:#fff;border:1px solid #16a34a}
.qex-vacio{padding:40px 20px;text-align:center;color:var(--text-muted)}
@media (max-width:700px){.qex-al{grid-template-columns:1fr}.qex-al .acc{justify-content:flex-start}}
@media print{.qex-buscar,.qex-acc,.qex-tabs,.qex-al .acc{display:none}}
`;

export async function renderExpediente() {
  if (!document.getElementById('qex-css')) { const st = document.createElement('style'); st.id = 'qex-css'; st.textContent = CSS; document.head.appendChild(st); }
  const pedido = sessionStorage.getItem('dst_expediente_uid');
  if (pedido) { sessionStorage.removeItem('dst_expediente_uid'); _uid = Number(pedido); _tab = sessionStorage.getItem('dst_expediente_tab') || 'resumen'; sessionStorage.removeItem('dst_expediente_tab'); _datos = null; }
  const cont = document.getElementById('view-expediente');
  cont.innerHTML = `<div class="qex">
    <div class="qex-buscar">
      <div class="qex-campo"><input type="search" id="qex-q" placeholder="Buscar colaborador por nombre, usuario o correo…" autocomplete="off" aria-label="Buscar colaborador"><div class="qex-res" id="qex-res" hidden></div></div>
      <label class="qex-mut" for="qex-dias">Periodo</label>
      <select id="qex-dias">${[7, 30, 90, 180, 365].map(d => `<option value="${d}" ${d === _dias ? 'selected' : ''}>Últimos ${d} días</option>`).join('')}</select>
    </div>
    <div id="qex-cuerpo">${_uid ? '<div class="qex-vacio">Cargando expediente…</div>' : '<div class="qex-vacio">🗂️<br><b>Elige un colaborador</b><br>Verás todo su historial: alertas, accesos, actividad por día, módulos, IPs, seguridad y documentos.</div>'}</div>
  </div>`;
  enlazarBuscador();
  document.getElementById('qex-dias').addEventListener('change', e => { _dias = Number(e.target.value); if (_uid) cargar(); });
  if (_uid) cargar();
}

function enlazarBuscador() {
  const q = document.getElementById('qex-q'), res = document.getElementById('qex-res');
  let t = null;
  const buscar = async () => {
    const texto = q.value.trim();
    try {
      const { rows } = await Store.getUsers(texto);
      _busca = rows || [];
      res.innerHTML = _busca.slice(0, 30).map(u => `<button type="button" data-uid="${u.id}"><b>${esc(`${u.nombre} ${u.apellidos || ''}`.trim())}</b><small>@${esc(u.username)} · ${esc(u.area || u.rol || '')}${u.suspendida_en ? ' · suspendida' : ''}</small></button>`).join('') || '<p class="qex-mut" style="padding:10px 12px;margin:0">Sin resultados.</p>';
      res.hidden = false;
    } catch (e) { res.innerHTML = `<p class="qex-mut" style="padding:10px 12px;margin:0">${esc(e.message)}</p>`; res.hidden = false; }
  };
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(buscar, 250); });
  q.addEventListener('focus', () => { if (!res.innerHTML) buscar(); else res.hidden = false; });
  q.addEventListener('keydown', e => { if (e.key === 'Escape') res.hidden = true; if (e.key === 'ArrowDown') res.querySelector('button')?.focus(); });
  res.addEventListener('click', e => { const b = e.target.closest('[data-uid]'); if (!b) return; _uid = Number(b.dataset.uid); _tab = 'resumen'; res.hidden = true; q.value = ''; cargar(); });
  document.addEventListener('click', e => { if (!e.target.closest('.qex-campo')) res.hidden = true; });
}

async function cargar() {
  const cuerpo = document.getElementById('qex-cuerpo');
  if (!cuerpo) return;
  cuerpo.innerHTML = '<div class="qex-vacio">Reuniendo el historial…</div>';
  try { _datos = await Store.getExpediente(_uid, _dias); }
  catch (e) { cuerpo.innerHTML = `<div class="qex-vacio" style="color:var(--danger)">No se pudo cargar el expediente: ${esc(e.message)}</div>`; return; }
  pintar();
}

function pintar() {
  const cuerpo = document.getElementById('qex-cuerpo');
  const d = _datos, u = d.usuario, r = d.resumen;
  const ini = (u.nombre_completo || u.username).split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase();
  const bloqueada = u.bloqueada_hasta && new Date(u.bloqueada_hasta) > new Date();
  const estado = u.suspendida_en ? `<span class="qex-chip mal" title="${esc(u.suspendida_motivo || '')}">🚫 Suspendida</span>` : bloqueada ? '<span class="qex-chip av">🔒 Bloqueada</span>' : u.estado === 'activo' ? '<span class="qex-chip ok">Cuenta activa</span>' : `<span class="qex-chip">${esc(u.estado)}</span>`;
  const tabs = [
    ['resumen', 'Resumen'],
    ['alertas', `Alertas <span class="n ${r.alertas_sin_revisar ? 'mal' : ''}">${r.alertas}</span>`],
    ['accesos', `Accesos <span class="n">${(d.intentos || []).length}</span>`],
    ['seguridad', `Seguridad <span class="n">${(d.seguridad || []).length}</span>`],
    ['documentos', `Documentos <span class="n">${(d.documentos || []).length}</span>`],
  ];
  cuerpo.innerHTML = `
    <div class="qex">
      <div class="qex-cab">
        <div class="qex-quien"><span class="qex-av">${esc(ini)}</span><div>
          <h2>${esc(u.nombre_completo || u.username)}</h2>
          <p>@${esc(u.username)} · ${esc(u.cargo || 'Sin cargo')} · ${esc(u.area || 'Sin área')} · ${esc(u.rol || '')}${u.correo ? ' · ' + esc(u.correo) : ''}</p>
          <div class="qex-chips">${estado}
            ${u.totp_enabled ? '<span class="qex-chip ok">2FA activo</span>' : '<span class="qex-chip mal">Sin 2FA</span>'}
            ${u.sesiones_activas ? `<span class="qex-chip ok">🟢 ${u.sesiones_activas} sesión(es) abierta(s)</span>` : '<span class="qex-chip">Sin sesión abierta</span>'}
            ${(u.modulos_otorgados || []).length ? `<span class="qex-chip">Módulos extra: ${esc(u.modulos_otorgados.join(', '))}</span>` : ''}
            ${r.ultima_actividad ? `<span class="qex-chip">Última actividad: ${esc(formatDateTime(r.ultima_actividad))}</span>` : ''}
          </div></div></div>
        <div class="qex-acc">
          <button class="btn btn-sm btn-secondary" id="qex-hoy">🕵️ Actividad de hoy</button>
          <button class="btn btn-sm btn-secondary" id="qex-imprimir">🖨️ Imprimir expediente</button>
        </div>
      </div>
      <div class="qex-kpis">
        <div class="qex-kpi"><b>${r.dias_activo}</b><span>Días con actividad</span></div>
        <div class="qex-kpi"><b>${r.acciones}</b><span>Acciones</span></div>
        <div class="qex-kpi"><b>${r.cambios}</b><span>Cambios</span></div>
        <div class="qex-kpi ${r.alertas_sin_revisar ? 'mal' : ''}"><b>${r.alertas}</b><span>Alertas perimetrales${r.alertas_sin_revisar ? ` · ${r.alertas_sin_revisar} sin revisar` : ''}</span></div>
        <div class="qex-kpi ${r.intentos_fallidos ? 'av' : ''}"><b>${r.intentos_fallidos}</b><span>Intentos fallidos</span></div>
        <div class="qex-kpi ${r.denegados ? 'av' : ''}"><b>${r.denegados}</b><span>Accesos denegados</span></div>
        <div class="qex-kpi ${r.descargas ? 'av' : ''}"><b>${r.descargas}</b><span>Descargas / impresiones</span></div>
        <div class="qex-kpi"><b>${r.ips}</b><span>IPs distintas</span></div>
        <div class="qex-kpi"><b>${r.firmas}</b><span>Firmas en documentos</span></div>
      </div>
      <div class="qex-tabs" role="tablist">${tabs.map(([id, t]) => `<button role="tab" data-tab="${id}" aria-selected="${_tab === id}">${t}</button>`).join('')}</div>
      <div id="qex-panel">${panel(_tab)}</div>
      <p class="qex-mut" style="margin:0">Periodo: últimos ${d.dias} días · Perímetro: ${esc(d.perimetro || 'no configurado')} · Fuente: auditoría corporativa, accesos, ubicaciones, sesiones y registro de documentos. Esta consulta queda registrada.</p>
    </div>`;
  cuerpo.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
    _tab = b.dataset.tab;
    cuerpo.querySelectorAll('[data-tab]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    document.getElementById('qex-panel').innerHTML = panel(_tab);
    enlazarPanel();
  }));
  document.getElementById('qex-hoy').addEventListener('click', () => abrirActividadDia(u.id, diaLima(), u.nombre_completo));
  document.getElementById('qex-imprimir').addEventListener('click', () => {
    if (!window.QubiraDoc) { toast('No se pudo cargar la verificación en dos pasos. Recarga la página.', 'error'); return; }
    window.QubiraDoc.imprimir({ titulo: `Expediente de ${u.nombre_completo || u.username}` });
  });
  enlazarPanel();
}

function panel(tab) {
  const d = _datos;
  if (tab === 'alertas') {
    if (!d.alertas.length) return `<div class="qex-panel qex-vacio">✅ Sin inicios fuera del perímetro en los últimos ${d.dias} días.</div>`;
    return `<div class="qex-panel"><h3>Alertas perimetrales (${d.alertas.length})</h3>${d.alertas.map(a => `
      <div class="qex-al ${a.reconocida ? 'rec' : ''}">
        <span class="tag">${a.reconocida ? '✓ Reconocida' : '🚨 Sin revisar'}</span>
        <div><b>${esc(formatDateTime(a.created_at))}</b> · <span class="qex-mono">${esc(a.ip_address || '—')}</span> · ${Number(a.latitude).toFixed(5)}, ${Number(a.longitude).toFixed(5)}
          <div class="qex-mut">${esc(a.address || 'Ubicación remota')}</div>
          ${a.reconocida ? `<div class="qex-mut" style="color:#14532d"><b>${esc(a.reconocida.clasificacion)}</b> · ${esc(a.reconocida.motivo)} — ${esc(a.reconocida.reconocido_por || 'DST')}, ${esc(formatDateTime(a.reconocida.reconocido_en))}</div>` : ''}</div>
        <div class="acc">
          <button class="btn btn-sm btn-secondary" data-dia="${esc(diaLima(a.created_at))}">🕵️ Actividad del día</button>
          ${a.reconocida ? '' : `<button class="btn btn-sm qex-ok" data-reconocer="${a.id}">✓ Reconocer</button>`}
        </div>
      </div>`).join('')}</div>`;
  }
  if (tab === 'accesos') {
    return `<div class="qex-dos">
      <div class="qex-panel"><h3>Intentos de inicio de sesión</h3><div class="qex-scroll"><table class="qex-tabla"><thead><tr><th>Fecha</th><th>Resultado</th><th>IP</th><th>Navegador</th></tr></thead><tbody>
        ${(d.intentos || []).map(i => `<tr><td>${esc(formatDateTime(i.created_at))}</td><td>${i.success ? '<span class="qex-chip ok">Correcto</span>' : '<span class="qex-chip mal">Fallido</span>'}</td><td class="qex-mono">${esc(i.ip || '—')}</td><td class="qex-mut">${esc((i.user_agent || '').split(' ')[0])}</td></tr>`).join('') || '<tr><td colspan="4" class="qex-mut">Sin registros.</td></tr>'}
      </tbody></table></div></div>
      <div class="qex-col">
        <div class="qex-panel"><h3>IPs usadas</h3><div class="qex-scroll" style="max-height:220px"><table class="qex-tabla"><thead><tr><th>IP</th><th>Veces</th><th>Última vez</th></tr></thead><tbody>
          ${(d.ips || []).map(i => `<tr><td class="qex-mono">${esc(i.ip)}${i.categoria && i.categoria !== 'observacion' ? ` <span class="qex-chip ${i.categoria === 'bloqueada' || i.categoria === 'sospechosa' ? 'mal' : 'ok'}">${esc(i.categoria)}</span>` : ''}</td><td>${i.veces}</td><td class="qex-mut">${esc(formatDateTime(i.ultima))}</td></tr>`).join('') || '<tr><td colspan="3" class="qex-mut">Sin registros.</td></tr>'}
        </tbody></table></div></div>
        <div class="qex-panel"><h3>Ubicaciones de inicio</h3><div class="qex-scroll" style="max-height:220px"><table class="qex-tabla"><tbody>
          ${(d.ubicaciones || []).slice(0, 200).map(l => `<tr><td>${esc(formatDateTime(l.created_at))}</td><td>${l.fuera ? '<span class="qex-chip mal">Fuera</span>' : '<span class="qex-chip ok">Dentro</span>'}</td><td class="qex-mut">${esc(l.address || `${Number(l.latitude).toFixed(4)}, ${Number(l.longitude).toFixed(4)}`)}</td></tr>`).join('') || '<tr><td class="qex-mut">Sin registros.</td></tr>'}
        </tbody></table></div></div>
        <div class="qex-panel"><h3>Sesiones</h3><div class="qex-scroll" style="max-height:200px"><table class="qex-tabla"><tbody>
          ${(d.sesiones || []).map(s => `<tr><td>${esc(formatDateTime(s.created_at))}</td><td>${s.activa ? '<span class="qex-chip ok">Abierta</span>' : '<span class="qex-chip">Cerrada</span>'}</td><td class="qex-mono">${esc(s.ip_address || '—')}</td></tr>`).join('') || '<tr><td class="qex-mut">Sin registros.</td></tr>'}
        </tbody></table></div></div>
      </div></div>`;
  }
  if (tab === 'seguridad') {
    return `<div class="qex-panel"><h3>Eventos de seguridad</h3><div class="qex-scroll"><table class="qex-tabla"><thead><tr><th>Fecha</th><th>Evento</th><th>IP</th><th>Detalle</th></tr></thead><tbody>
      ${(d.seguridad || []).map(e => `<tr><td style="white-space:nowrap">${esc(formatDateTime(e.created_at))}</td><td><b style="color:${/denied|locked|suspend|blocked|failed/.test(e.action_type) ? '#b91c1c' : /DOC_/.test(e.action_type) ? '#b45309' : '#334155'}">${esc(e.etiqueta)}</b></td><td class="qex-mono">${esc(e.ip || '—')}</td><td class="qex-mut qex-mono">${esc(e.path || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="qex-mut">Sin eventos de seguridad en el periodo.</td></tr>'}
    </tbody></table></div></div>`;
  }
  if (tab === 'documentos') {
    return `<div class="qex-panel"><h3>Firmas y acciones en documentos</h3><div class="qex-scroll"><table class="qex-tabla"><thead><tr><th>Fecha</th><th>Acción</th><th>Documento</th><th>Comentario</th></tr></thead><tbody>
      ${(d.documentos || []).map(x => `<tr><td style="white-space:nowrap">${esc(formatDateTime(x.fecha))}</td><td>${esc(ACCION_DOC[x.accion] || x.accion)} <span class="qex-mut">como ${esc(x.area)}</span></td><td><span class="qex-mono">${esc(x.codigo || '')}</span><div class="qex-mut">${esc(x.titulo || '')}</div></td><td class="qex-mut">${esc(x.comentario || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="qex-mut">Sin firmas en el periodo.</td></tr>'}
    </tbody></table></div></div>`;
  }
  // Resumen: calendario de actividad, módulos y días
  const porDia = Object.fromEntries((d.por_dia || []).map(x => [x.dia, x]));
  const max = Math.max(1, ...(d.por_dia || []).map(x => x.total));
  const hoy = new Date(diaLima() + 'T12:00:00-05:00');
  const inicio = new Date(hoy); inicio.setDate(inicio.getDate() - d.dias + 1);
  const relleno = (inicio.getDay() + 6) % 7; // semanas desde lunes
  const celdas = [];
  for (let i = 0; i < relleno; i++) celdas.push('<i style="visibility:hidden"></i>');
  for (let f = new Date(inicio); f <= hoy; f.setDate(f.getDate() + 1)) {
    const k = f.toLocaleDateString('en-CA', { timeZone: 'America/Lima' }), x = porDia[k];
    const alerta = (d.alertas || []).some(a => diaLima(a.created_at) === k && !a.reconocida);
    if (!x && !alerta) { celdas.push(`<i title="${esc(fechaCorta(k))}: sin actividad"></i>`); continue; }
    const n = x ? x.total : 0, nivel = n === 0 ? 0 : Math.ceil(n / max * 4);
    const color = alerta ? '#dc2626' : ['#e0e7ff', '#c7d2fe', '#a5b4fc', '#6366f1', '#4338ca'][nivel];
    celdas.push(`<button type="button" data-dia="${k}" style="background:${color}" title="${esc(fechaCorta(k))}: ${n} acciones${alerta ? ' · alerta sin revisar' : ''}" aria-label="${esc(fechaCorta(k))}, ${n} acciones"></button>`);
  }
  const maxMod = Math.max(1, ...(d.modulos || []).map(m => m.total));
  return `<div class="qex-dos">
    <div class="qex-col">
      <div class="qex-panel"><h3>Actividad por día · pulsa un día para ver el detalle</h3>
        <div class="qex-cal ${d.dias > 120 ? 'largo' : ''}">${celdas.join('')}</div>
        <div class="qex-leyenda">Menos <i style="background:#e0e7ff"></i><i style="background:#a5b4fc"></i><i style="background:#6366f1"></i><i style="background:#4338ca"></i> Más · <i style="background:#dc2626"></i> Alerta sin revisar</div>
      </div>
      <div class="qex-panel"><h3>Días con actividad</h3><div class="qex-scroll" style="max-height:360px"><table class="qex-tabla"><thead><tr><th>Día</th><th>Horario</th><th>Acciones</th><th>Cambios</th><th>Riesgo</th><th></th></tr></thead><tbody>
        ${(d.por_dia || []).map(x => `<tr><td style="white-space:nowrap;text-transform:capitalize">${esc(fechaCorta(x.dia))}</td><td class="qex-mut">${hora(x.primera)}–${hora(x.ultima)}</td><td>${x.total}</td><td>${x.cambios}</td>
          <td>${x.denegados ? `<span class="qex-chip mal">${x.denegados} denegados</span> ` : ''}${x.descargas ? `<span class="qex-chip av">${x.descargas} descargas</span>` : ''}</td>
          <td><button class="btn btn-sm btn-secondary" data-dia="${x.dia}">Ver día</button></td></tr>`).join('') || '<tr><td colspan="6" class="qex-mut">Sin actividad en el periodo.</td></tr>'}
      </tbody></table></div></div>
    </div>
    <div class="qex-panel" style="align-self:start"><h3>Módulos que usa</h3>
      ${(d.modulos || []).map(m => `<div class="qex-mod"><div><b>${esc(m.modulo)}</b><span class="qex-mut">${m.total} · ${m.cambios} cambios</span></div><div class="qex-barra"><i style="width:${Math.round(m.total / maxMod * 100)}%"></i></div></div>`).join('') || '<p class="qex-mut">Sin actividad registrada.</p>'}
    </div>
  </div>`;
}

function enlazarPanel() {
  const p = document.getElementById('qex-panel');
  const cal = p.querySelector('.qex-cal');
  if (cal) cal.scrollLeft = cal.scrollWidth; // lo más reciente a la vista
  const u = _datos.usuario;
  p.querySelectorAll('[data-dia]').forEach(b => b.addEventListener('click', () => {
    const a = (_datos.alertas || []).find(x => diaLima(x.created_at) === b.dataset.dia);
    abrirActividadDia(u.id, b.dataset.dia, u.nombre_completo, a ? { alerta: { id: a.id, reconocida: a.reconocida, distancia: 0 }, onReconocer: () => promptReconocerAlerta(a.id, u.nombre_completo, cargar) } : {});
  }));
  p.querySelectorAll('[data-reconocer]').forEach(b => b.addEventListener('click', () => promptReconocerAlerta(b.dataset.reconocer, u.nombre_completo, cargar)));
}

/* Abrir el expediente de alguien desde otras pantallas */
export function abrirExpediente(uid, tab) {
  sessionStorage.setItem('dst_expediente_uid', String(uid));
  if (tab) sessionStorage.setItem('dst_expediente_tab', tab);
  window.navigateToView && window.navigateToView('expediente');
}
window.abrirExpediente = abrirExpediente;
