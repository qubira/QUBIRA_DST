import { Store } from './storage.js';
import { icon, escapeHtml, formatDateTime } from './utils.js';
import { confirmDialog, openModal, closeModal, toast } from './ui.js';
import { abrirActividadDia } from './actividad-dia.js?v=3';
import { isPointInPolygon, distanceToPolygon, calculatePolygonAreaKm2, calculateCentroid } from './geo-utils.js';

let _locations = [];
let _activeSessions = [];
let _geofence = null;
let _filterStatus = 'all'; // 'all' | 'active' | 'today' | 'suspended'
let _searchQuery = '';
const _addressCache = {};

const QAL_CSS = `
.qal-lista{display:grid;gap:10px;padding:12px}
.qal-card{display:grid;grid-template-columns:180px minmax(170px,1.1fr) minmax(170px,1.2fr) minmax(130px,.8fr) minmax(130px,.8fr);gap:10px 18px;align-items:center;
  padding:14px 16px;border:1px solid #fecaca;border-left:4px solid #dc2626;border-radius:12px;background:linear-gradient(90deg,#fff5f5,#fff 40%)}
.qal-card.rec{border-color:#bbf7d0;border-left-color:#16a34a;background:linear-gradient(90deg,#f0fdf4,#fff 40%)}
.qal-riesgo{display:grid;gap:4px;justify-items:start}
.qal-riesgo small{font-size:11px;color:#b91c1c;font-weight:600}.qal-card.rec .qal-riesgo small{color:#15803d}
.qal-badge{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.02em;white-space:nowrap;text-transform:uppercase;background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5}
.qal-badge.rec{background:#dcfce7;color:#15803d;border-color:#86efac;text-transform:none}
.qal-dist{font-size:12px;font-weight:700;color:#9a3412;background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:1px 7px}
.qal-persona{display:flex;gap:10px;align-items:center;min-width:0}
.qal-persona b{display:block;font-size:13.5px;color:var(--text)}.qal-persona small{font-size:11.5px;color:var(--text-muted)}
.qal-av{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:13px;background:#fee2e2;color:#b91c1c;flex:none}
.qal-card.rec .qal-av{background:#dcfce7;color:#15803d}
.qal-dato{display:grid;gap:2px;min-width:0}
.qal-dato small{font-size:10.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted);font-weight:600}
.qal-dato b{font-size:12.5px;color:var(--text);display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.qal-mono{font-family:ui-monospace,monospace}.qal-dato em{font-style:normal;font-family:inherit;color:#059669;font-size:11px;font-weight:600}
.qal-corta{font-size:11.5px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:6px}
.qal-chip{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;padding:1px 8px;border-radius:999px;background:#f1f5f9;color:#475569}
.qal-chip.vivo{background:#fee2e2;color:#b91c1c}.qal-chip.vivo i{width:6px;height:6px;border-radius:50%;background:#dc2626;animation:qalpulso 1.4s infinite}
.qal-chip.mal{background:#1f2937;color:#fff}
@keyframes qalpulso{50%{opacity:.25}}
.qal-acciones{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;border-top:1px dashed #f1d5d5;padding-top:10px}
.qal-card.rec .qal-acciones{border-top-color:#d1fae5}
.qal-ok{background:#16a34a;color:#fff;border:1px solid #16a34a}.qal-ok:hover{background:#15803d}
.qal-nota{grid-column:1/-1;margin:0;font-size:12px;color:#14532d;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:6px 10px}
.qal-nota span{color:#4b5563}
@media (max-width:1100px){.qal-card{grid-template-columns:1fr 1fr}.qal-riesgo{grid-column:1/-1;grid-auto-flow:column;justify-content:start;align-items:center}}
@media (max-width:620px){.qal-card{grid-template-columns:1fr}.qal-acciones{justify-content:stretch}.qal-acciones .btn{flex:1}}
@media print{.qal-acciones{display:none}}
`;

export async function renderAlertasPerimetrales() {
  if (!document.getElementById('qal-css')) { const st = document.createElement('style'); st.id = 'qal-css'; st.textContent = QAL_CSS; document.head.appendChild(st); }
  const container = document.getElementById('view-alertas-perimetrales');
  if (!container) return;

  container.innerHTML = `
    <div style="padding:40px 20px;text-align:center;">
      <div class="empty-state">
        <p>Analizando geocercas y registros de inicio de sesión…</p>
      </div>
    </div>
  `;

  await loadData();
}

async function loadData() {
  try {
    const [locationsData, geofenceData] = await Promise.all([
      Store.getLocations().catch(() => ({ locations: [], active: [] })),
      Store.getGeofence()
    ]);

    const simLocations = Store.getSimulatedLocations();
    _locations = [...simLocations, ...(locationsData.locations || [])];
    _activeSessions = locationsData.active || [];
    _geofence = geofenceData;

    renderViewContent();
  } catch (err) {
    console.error('[ALERTAS] Error cargando datos:', err);
    const container = document.getElementById('view-alertas-perimetrales');
    if (container) {
      container.innerHTML = `
        <div class="empty-state" style="padding:40px;text-align:center;">
          <p style="color:var(--danger);font-weight:600;">Error al cargar datos forenses de geocercas: ${escapeHtml(err.message || 'Error de conexión')}</p>
          <button class="btn btn-primary" onclick="window.renderAlertasPerimetrales()">Reintentar</button>
        </div>
      `;
    }
  }
}

function getOutOfPerimeterAlerts() {
  if (!_geofence || !_geofence.points || _geofence.points.length < 3) {
    return [];
  }

  const polygon = _geofence.points;
  const alerts = [];

  _locations.forEach(loc => {
    const lat = parseFloat(loc.latitude);
    const lng = parseFloat(loc.longitude);
    if (isNaN(lat) || isNaN(lng)) return;

    const inside = isPointInPolygon([lat, lng], polygon);
    if (!inside) {
      const distanceKm = distanceToPolygon([lat, lng], polygon);
      alerts.push({
        ...loc,
        distanceOutKm: distanceKm,
        riskLevel: 'SOSPECHOSO ALTO',
        isActiveSession: _activeSessions.some(s => s.usuario_id === loc.usuario_id || s.id === loc.id)
      });
    }
  });

  // Actualizar contador del menú lateral
  const navBadge = document.getElementById('nav-alert-counter');
  const sinRevisar = alerts.filter(a => !a.reconocida).length;
  if (navBadge) {
    navBadge.textContent = sinRevisar;
    navBadge.style.display = sinRevisar > 0 ? 'inline-block' : 'none';
  }

  return alerts;
}

function renderViewContent() {
  const container = document.getElementById('view-alertas-perimetrales');
  if (!container) return;

  const todas = getOutOfPerimeterAlerts();
  const allAlerts = todas.filter(a => !a.reconocida);          // alertas activas (sin revisar)
  const reconocidas = todas.filter(a => a.reconocida);         // historial: graves ya reconocidas
  const activeAlertsCount = allAlerts.filter(a => a.isActiveSession).length;
  const uniqueUsersCount = new Set(allAlerts.map(a => a.usuario_id)).size;
  const perimeterVertices = _geofence?.points?.length || 0;
  const perimeterArea = _geofence?.points ? calculatePolygonAreaKm2(_geofence.points).toFixed(1) : '0';

  container.innerHTML = `
    <!-- Barra Superior de Resumen y Acciones -->
    <div class="geo-alert-topbar">
      <div class="geo-alert-title-box">
        <div class="geo-alert-icon-main">
          <svg class="icon" style="width:24px;height:24px;"><use href="#icon-alert-triangle"></use></svg>
        </div>
        <div>
          <h2 style="margin:0;font-size:17px;font-weight:700;color:var(--text);">Reporte Forense de Inicios Fuera de Perímetro</h2>
          <div style="font-size:12.5px;color:var(--text-muted);margin-top:2px;">
            Auditoría de seguridad geoespacial — Accesos detectados fuera del rango autorizado clasificados como <strong>Sospechoso Alto</strong>.
          </div>
        </div>
      </div>

      <div class="geo-alert-actions-bar">
        ${perimeterVertices >= 3 ? `
          <button class="btn btn-primary btn-sm" id="btn-goto-edit-map" title="Editar y mover los vértices del perímetro actual en el mapa">
            ✏️ Editar Perímetro
          </button>
        ` : ''}
        <button class="btn btn-secondary btn-sm" id="btn-goto-draw-map" title="Abrir el mapa interactivo para delimitar perímetro nuevo">
          📐 ${perimeterVertices >= 3 ? 'Nuevo Perímetro' : 'Dibujar Perímetro'}
        </button>
        <button class="btn btn-secondary btn-sm" id="btn-export-csv" title="Descargar auditoría en formato CSV">
          📥 Exportar CSV
        </button>
        <button class="btn btn-secondary btn-sm" id="btn-print-report" title="Imprimir informe forense">
          🖨️ Imprimir
        </button>
        <button class="btn btn-danger btn-sm" id="btn-simulate-alert" title="Crear un intento simulado fuera del perímetro para probar la alerta en tiempo real">
          🧪 Probar Alerta en Vivo
        </button>
      </div>
    </div>

    <!-- Tarjetas de Métricas Forenses -->
    <div class="geo-kpi-grid" style="margin-bottom:20px;">
      <div class="geo-kpi-card" style="border-left: 4px solid var(--danger);">
        <div class="geo-kpi-icon red">
          <svg class="icon"><use href="#icon-alert-triangle"></use></svg>
        </div>
        <div>
          <div class="geo-kpi-num" style="color:var(--danger);">${allAlerts.length}</div>
          <div class="geo-kpi-label">Inicios Fuera de Perímetro</div>
        </div>
      </div>

      <div class="geo-kpi-card" style="border-left: 4px solid #ea580c;">
        <div class="geo-kpi-icon amber">
          <svg class="icon"><use href="#icon-clock"></use></svg>
        </div>
        <div>
          <div class="geo-kpi-num" style="color:#ea580c;">${activeAlertsCount}</div>
          <div class="geo-kpi-label">Sesiones Activas Fuera de Zona</div>
        </div>
      </div>

      <div class="geo-kpi-card" style="border-left: 4px solid var(--primary);">
        <div class="geo-kpi-icon blue">
          <svg class="icon"><use href="#icon-users"></use></svg>
        </div>
        <div>
          <div class="geo-kpi-num">${uniqueUsersCount}</div>
          <div class="geo-kpi-label">Usuarios con Alertas</div>
        </div>
      </div>

      <div class="geo-kpi-card" style="border-left: 4px solid var(--success);">
        <div class="geo-kpi-icon green">
          <svg class="icon"><use href="#icon-shield"></use></svg>
        </div>
        <div>
          <div class="geo-kpi-num" style="font-size:18px;font-weight:700;">
            ${perimeterVertices >= 3 ? `<span style="color:var(--success);">Activo (${perimeterVertices} pts)</span>` : '<span style="color:var(--warning);">No configurado</span>'}
          </div>
          <div class="geo-kpi-label">${perimeterVertices >= 3 ? `Área aprox: ${perimeterArea} km²` : 'Dibuja el perímetro en el mapa'}</div>
        </div>
      </div>
    </div>

    <!-- Banner de Estado de la Geocerca -->
    <div class="geo-perimeter-status-banner ${perimeterVertices >= 3 ? 'active' : 'warning'}">
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
        <div class="status-indicator-dot ${perimeterVertices >= 3 ? 'green' : 'amber'}"></div>
        <div>
          <strong style="font-size:13px;display:block;">
            ${perimeterVertices >= 3 
              ? `🛡️ Perímetro Seguro Activo: "${escapeHtml(_geofence.name || 'Perímetro Corporativo Autorizado')}"` 
              : '⚠️ Ningún perímetro perimetral dibujado todavía'}
          </strong>
          <span style="font-size:12px;color:var(--text-muted);">
            ${perimeterVertices >= 3 
              ? `Todo inicio de sesión que ocurra fuera de los ${perimeterVertices} vértices delimitados en el mapa dispara automáticamente una alerta como "SOSPECHOSO ALTO".`
              : 'Para delimitar la zona de logeo permitida, haz clic en el botón "Dibujar Perímetro en Mapa" y traza los puntos con el ratón.'}
          </span>
        </div>
      </div>

      <div style="display:flex;gap:8px;align-items:center;">
        ${Store.getSimulatedLocations().length > 0 ? `
          <button class="btn btn-secondary btn-sm" id="btn-clear-simulated" title="Remover registros de prueba">
            🧹 Limpiar Registros de Prueba (${Store.getSimulatedLocations().length})
          </button>
        ` : ''}
        ${perimeterVertices >= 3 ? `
          <button class="btn btn-primary btn-sm" id="btn-edit-perimeter-banner" title="Mover y ajustar vértices del perímetro en el mapa">
            ✏️ Editar Vértices
          </button>
        ` : ''}
        <button class="btn btn-secondary btn-sm" id="btn-manage-perimeter">
          ${perimeterVertices >= 3 ? '📐 Redibujar Nuevo' : '📐 Trazar Perímetro en Mapa'}
        </button>
      </div>
    </div>

    <!-- Filtros y Barra de Búsqueda -->
    <div class="geo-alert-toolbar">
      <div class="geo-alert-filter-group">
        <button class="geo-filter-btn ${(_filterStatus === 'all') ? 'active' : ''}" data-status="all">
          Todos los Sospechosos Altos (${allAlerts.length})
        </button>
        <button class="geo-filter-btn ${(_filterStatus === 'active') ? 'active' : ''}" data-status="active">
          ⚡ En Vivo / Sesión Activa (${activeAlertsCount})
        </button>
        <button class="geo-filter-btn ${(_filterStatus === 'today') ? 'active' : ''}" data-status="today">
          📅 Registrados Hoy
        </button>
        <button class="geo-filter-btn ${(_filterStatus === 'suspended') ? 'active' : ''}" data-status="suspended">
          🚫 Cuentas Suspendidas
        </button>
        <button class="geo-filter-btn ${(_filterStatus === 'historial') ? 'active' : ''}" data-status="historial" title="Alertas graves que DST ya verificó como movimiento reconocido">
          ✓ Reconocidas · historial (${reconocidas.length})
        </button>
      </div>

      <div class="geo-search-box-wrap">
        <svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
        <input type="text" id="alert-search-input" placeholder="Buscar por usuario, nombre, IP o ciudad..." value="${escapeHtml(_searchQuery)}">
      </div>
    </div>

    <!-- Contenedor del Listado y Tabla Forense -->
    <div class="card" style="margin-top:14px;border:1px solid var(--border);border-radius:var(--radius);overflow:hidden;box-shadow:var(--shadow);">
      <div id="alerts-table-container"></div>
    </div>
  `;

  renderTableRows(todas);
  setupEvents();
}

function renderTableRows(allAlerts) {
  const container = document.getElementById('alerts-table-container');
  if (!container) return;

  // El historial muestra solo las reconocidas; el resto de filtros, solo las alertas sin revisar
  let filtered = allAlerts.filter(a => _filterStatus === 'historial' ? a.reconocida : !a.reconocida);

  // Filtro por estado
  if (_filterStatus === 'historial') {
    // ya filtrado
  } else if (_filterStatus === 'active') {
    filtered = filtered.filter(a => a.isActiveSession);
  } else if (_filterStatus === 'today') {
    const today = new Date().toISOString().slice(0, 10);
    filtered = filtered.filter(a => (a.created_at || '').slice(0, 10) === today);
  } else if (_filterStatus === 'suspended') {
    filtered = filtered.filter(a => a.usuario_estado === 'suspendido');
  }

  // Filtro por texto de búsqueda
  if (_searchQuery) {
    const q = _searchQuery.toLowerCase();
    filtered = filtered.filter(a => {
      return (a.username || '').toLowerCase().includes(q) ||
             (a.nombre || '').toLowerCase().includes(q) ||
             (a.apellidos || '').toLowerCase().includes(q) ||
             (a.ip_address || '').toLowerCase().includes(q) ||
             (a.address || '').toLowerCase().includes(q);
    });
  }

  if (filtered.length === 0) {
    if (!_geofence || !_geofence.points || _geofence.points.length < 3) {
      container.innerHTML = `
        <div class="empty-state" style="padding:48px 20px;text-align:center;">
          <div style="font-size:36px;margin-bottom:12px;">📐</div>
          <strong style="font-size:15px;display:block;margin-bottom:6px;">No se ha delimitado un perímetro seguro aún</strong>
          <p style="color:var(--text-muted);max-width:440px;margin:0 auto 16px;">
            Dibuja el perímetro en el mapa interactivo haciendo clic sobre la zona geográfica autorizada. Los inicios de sesión fuera de esa frontera aparecerán aquí clasificados como <strong>Sospechoso Alto</strong>.
          </p>
          <button class="btn btn-primary" onclick="window.navigateToGeofenceDrawing()">
            Dibujar Perímetro en el Mapa
          </button>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="empty-state" style="padding:48px 20px;text-align:center;">
        <div style="font-size:36px;margin-bottom:12px;">✅</div>
        <strong style="font-size:15px;display:block;margin-bottom:6px;">${_filterStatus === 'historial' ? 'Todavía no hay movimientos reconocidos' : 'No hay alertas sin revisar'}</strong>
        <p style="color:var(--text-muted);max-width:440px;margin:0 auto 16px;">
          Todos los accesos registrados se encuentran dentro de la zona segura corporativa o no coinciden con los filtros aplicados.
        </p>
        <button class="btn btn-secondary btn-sm" onclick="window.simulatePerimeterBreach()">
          🧪 Probar Alerta con Simulación
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = `<div class="qal-lista">${filtered.map(tarjetaAlerta).join('')}</div>`;
}

/* Una alerta = una tarjeta: riesgo, persona, dónde, cuándo y acciones, sin scroll horizontal */
function tarjetaAlerta(item) {
  const lat = parseFloat(item.latitude), lng = parseFloat(item.longitude);
  const accuracy = Math.round(item.accuracy || 0);
  const nombre = `${item.nombre || item.username || ''} ${item.apellidos || ''}`.trim();
  const initials = ((item.nombre?.[0] || item.username?.[0] || '?') + (item.apellidos?.[0] || '')).toUpperCase();
  const isSuspended = item.usuario_estado === 'suspendido';
  const rec = item.reconocida;
  const simulada = !/^\d+$/.test(String(item.id));
  const nombreAttr = escapeHtml(nombre).replace(/'/g, '&#39;');
  const estado = isSuspended ? '<span class="qal-chip mal">🚫 Cuenta suspendida</span>'
    : item.isActiveSession ? '<span class="qal-chip vivo"><i></i>Sesión activa</span>'
    : '<span class="qal-chip">Acceso finalizado</span>';
  return `
  <article class="qal-card ${rec ? 'rec' : ''}">
    <div class="qal-riesgo">
      ${rec
        ? `<span class="qal-badge rec">✓ Movimiento reconocido</span><small>Fue alerta grave</small>`
        : `<span class="qal-badge"><span class="pulsing-red-dot"></span>Sospechoso alto</span><small>Fuera del perímetro</small>`}
      <span class="qal-dist">+${item.distanceOutKm.toFixed(1)} km</span>
    </div>
    <div class="qal-persona">
      <span class="qal-av">${escapeHtml(initials)}</span>
      <div><b>${escapeHtml(nombre)}</b><small>@${escapeHtml(item.username)} · ${escapeHtml(item.rol || item.area || 'Colaborador')}</small></div>
    </div>
    <div class="qal-dato">
      <small>Ubicación</small>
      <b class="qal-mono">${lat.toFixed(5)}, ${lng.toFixed(5)} <em>±${accuracy} m</em></b>
      <span class="qal-corta" id="addr-forensic-${item.id}" title="${escapeHtml(item.address || '')}">${escapeHtml(item.address || 'Ubicación remota')}</span>
    </div>
    <div class="qal-dato">
      <small>Red</small>
      <b class="qal-mono">${escapeHtml(item.ip_address || '—')}${item.ip_address ? ` <button class="btn-copy-mini" onclick="window.copyToClipboard('${escapeHtml(item.ip_address)}')" title="Copiar IP" aria-label="Copiar IP">📋</button>` : ''}</b>
      <span class="qal-corta" title="${escapeHtml(item.user_agent || '')}">${escapeHtml(item.user_agent ? item.user_agent.split(' ')[0] : 'Dispositivo web')}</span>
    </div>
    <div class="qal-dato">
      <small>Fecha y hora</small>
      <b>${formatDateTime(item.created_at)}</b>
      <span class="qal-corta">${getTimeAgo(item.created_at)} · ${estado}</span>
    </div>
    <div class="qal-acciones">
      <button class="btn btn-sm btn-secondary" onclick="window.verActividadDia(${item.usuario_id}, '${escapeHtml(String(item.created_at || ''))}', '${nombreAttr}', '${escapeHtml(String(item.id))}')" title="Todo lo que hizo ese día">🕵️ Actividad</button>
      <button class="btn btn-sm btn-secondary" onclick="window.abrirExpediente && window.abrirExpediente(${Number(item.usuario_id)}, 'alertas')" title="Historial general: todas sus alertas, accesos y actividad">📂 Expediente</button>
      <button class="btn btn-sm btn-secondary" onclick="window.viewIncidentOnMap(${lat}, ${lng}, '${item.id}', ${item.usuario_id})" title="Centrar en el mapa">📍 Mapa</button>
      ${rec
        ? `<button class="btn btn-sm btn-secondary" onclick="window.reabrirAlerta('${escapeHtml(String(item.id))}')" title="Volver a tratarla como alerta activa">↩ Reabrir</button>`
        : simulada ? '' : `<button class="btn btn-sm qal-ok" onclick="window.reconocerAlerta('${escapeHtml(String(item.id))}', '${nombreAttr}')" title="Se verificó: pasa al historial como movimiento reconocido">✓ Reconocer</button>`}
      ${isSuspended
        ? `<button class="btn btn-sm btn-secondary" onclick="window.reactivateUserAlert(${item.usuario_id})">✓ Reactivar</button>`
        : rec ? '' : `<button class="btn btn-sm btn-danger" onclick="window.suspendUserAlert(${item.usuario_id}, '${escapeHtml(item.username)}', ${lat}, ${lng}, ${item.distanceOutKm.toFixed(1)})" title="Suspender la cuenta de inmediato">🚫 Suspender</button>`}
      <a href="https://www.google.com/maps?q=${lat},${lng}" target="_blank" rel="noopener" class="btn btn-sm btn-secondary" title="Abrir en Google Maps" aria-label="Abrir en Google Maps">🗺️</a>
    </div>
    ${rec ? `<p class="qal-nota"><b>${escapeHtml(rec.clasificacion)}</b> · ${escapeHtml(rec.motivo)} <span>— ${escapeHtml(rec.reconocido_por || 'DST')}, ${formatDateTime(rec.reconocido_en)}</span></p>` : ''}
  </article>`;
}

/* Reconocer: se verificó el movimiento; deja de contar como alerta y queda en el historial */
const CLASIFICACIONES_REC = ['Movimiento laboral autorizado', 'Trabajo remoto o comisión', 'Error de ubicación (GPS)', 'Otro'];
export function promptReconocerAlerta(locId, nombre, alTerminar) {
  const modal = openModal({
    title: '✓ Reconocer movimiento',
    size: 'sm',
    bodyHtml: `
      <div style="display:grid;gap:12px;font-size:13px">
        <p style="margin:0;color:var(--text-muted)">La alerta de <b style="color:var(--text)">${escapeHtml(nombre || 'este usuario')}</b> no se borra: pasa al <b>historial</b> como «grave · movimiento reconocido», con tu nombre, la fecha y el motivo. Deja de contar en las alertas activas.</p>
        <label style="display:grid;gap:4px"><b>Clasificación</b>
          <select id="rec-clasif" class="input">${CLASIFICACIONES_REC.map(c => `<option>${c}</option>`).join('')}</select></label>
        <label style="display:grid;gap:4px"><b>¿Qué se verificó?</b>
          <textarea id="rec-motivo" class="input" rows="3" maxlength="600" placeholder="Ej.: reunión con cliente en UTP, confirmado por su jefe inmediato"></textarea></label>
      </div>`,
    footerHtml: '<button class="btn btn-secondary" data-close>Cancelar</button><button class="btn btn-primary" id="rec-ok">✓ Reconocer</button>',
  });
  modal.querySelector('#rec-motivo').focus();
  modal.querySelector('#rec-ok').addEventListener('click', async ev => {
    const motivo = modal.querySelector('#rec-motivo').value.trim();
    if (motivo.length < 5) { toast('Escribe qué se verificó', 'error'); modal.querySelector('#rec-motivo').focus(); return; }
    ev.currentTarget.disabled = true;
    try {
      await Store.reconocerAlerta(locId, { clasificacion: modal.querySelector('#rec-clasif').value, motivo });
      closeModal();
      toast('Movimiento reconocido: la alerta pasó al historial', 'success');
      if (alTerminar) alTerminar(); else loadData();
    } catch (e) { toast(e.message, 'error'); ev.currentTarget.disabled = false; }
  });
}

async function reabrirAlerta(locId) {
  const ok = await confirmDialog('La alerta volverá a la lista activa y al contador. ¿Continuar?', { title: 'Reabrir alerta', confirmLabel: 'Reabrir', danger: false }).catch(() => false);
  if (!ok) return;
  try { await Store.reabrirAlerta(locId); toast('Alerta reabierta', 'info'); loadData(); }
  catch (e) { toast(e.message, 'error'); }
}

function setupEvents() {
  document.querySelectorAll('.geo-filter-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.geo-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      _filterStatus = btn.dataset.status;
      renderTableRows(getOutOfPerimeterAlerts());
    });
  });

  const searchInput = document.getElementById('alert-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      _searchQuery = e.target.value.trim();
      renderTableRows(getOutOfPerimeterAlerts());
    });
  }

  document.getElementById('btn-goto-draw-map')?.addEventListener('click', () => {
    window.navigateToGeofenceDrawing();
  });

  document.getElementById('btn-goto-edit-map')?.addEventListener('click', () => {
    window.navigateToGeofenceEditing();
  });

  document.getElementById('btn-edit-perimeter-banner')?.addEventListener('click', () => {
    window.navigateToGeofenceEditing();
  });

  document.getElementById('btn-manage-perimeter')?.addEventListener('click', () => {
    window.navigateToGeofenceDrawing();
  });

  document.getElementById('btn-export-csv')?.addEventListener('click', () => {
    exportAlertsCsv(getOutOfPerimeterAlerts());
  });

  document.getElementById('btn-print-report')?.addEventListener('click', () => {
    // Imprimir pide 2FA y sale con marca de agua (doc-seguro.js)
    if (!window.QubiraDoc) { alert('No se pudo cargar la verificación en dos pasos. Recarga la página.'); return; }
    window.QubiraDoc.imprimir({ titulo: 'Reporte de alertas perimetrales' });
  });

  document.getElementById('btn-simulate-alert')?.addEventListener('click', () => {
    window.simulatePerimeterBreach();
  });

  document.getElementById('btn-clear-simulated')?.addEventListener('click', () => {
    Store.clearSimulatedLocations();
    toast('Registros de simulación limpiados', 'info');
    loadData();
  });

  // Globales para acciones de fila
  window.verActividadDia = (userId, creadoEn, nombre, locId) => {
    const a = getOutOfPerimeterAlerts().find(x => String(x.id) === String(locId));
    abrirActividadDia(userId, creadoEn, nombre, {
      alerta: a && /^\d+$/.test(String(a.id)) ? { id: a.id, reconocida: a.reconocida, distancia: a.distanceOutKm } : null,
      onReconocer: () => promptReconocerAlerta(locId, nombre, loadData),
    });
  };
  window.reconocerAlerta = (locId, nombre) => promptReconocerAlerta(locId, nombre);
  window.reabrirAlerta = reabrirAlerta;
  window.viewIncidentOnMap = (lat, lng, locId, userId) => {
    // Guardar coordenadas de salto para el mapa
    sessionStorage.setItem('qubira_dst_jump_target', JSON.stringify({ lat, lng, locId, userId }));
    if (window.navigateToView) {
      window.navigateToView('geolocalizacion');
    }
  };

  window.navigateToGeofenceDrawing = () => {
    sessionStorage.setItem('qubira_dst_activate_drawing', 'true');
    if (window.navigateToView) {
      window.navigateToView('geolocalizacion');
    }
  };

  window.navigateToGeofenceEditing = () => {
    sessionStorage.setItem('qubira_dst_activate_editing', 'true');
    if (window.navigateToView) {
      window.navigateToView('geolocalizacion');
    }
  };

  window.suspendUserAlert = promptSuspendUserAlert;
  window.reactivateUserAlert = promptReactivateUserAlert;
  window.simulatePerimeterBreach = simulateOutOfRangeLogin;
  window.copyToClipboard = (text) => {
    navigator.clipboard?.writeText(text);
    toast(`IP copiada al portapapeles: ${text}`, 'success');
  };
}

function promptSuspendUserAlert(userId, username, lat, lng, distanceKm) {
  const modal = openModal({
    title: `🚨 Suspender Cuenta — Violación de Perímetro`,
    size: 'sm',
    bodyHtml: `
      <div style="font-size:13px;line-height:1.5;color:var(--text);margin-bottom:12px;">
        Se ha detectado un inicio de sesión clasificado como <strong>SOSPECHOSO ALTO</strong> para la cuenta <strong>@${escapeHtml(username)}</strong> a <strong>${distanceKm} km</strong> fuera del perímetro de seguridad corporativo.
      </div>

      <div style="background:#fee2e2;border:1px solid #f87171;border-radius:6px;padding:10px 12px;margin-bottom:14px;font-size:12px;color:#991b1b;">
        ⚠️ Al confirmar, la cuenta quedará suspendida en todo el ecosistema Qubira y sus sesiones activas serán revocadas inmediatamente.
      </div>

      <form id="form-suspend-perimeter">
        <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">Motivo de suspensión:</label>
        <textarea name="motivo" rows="2" class="input" style="width:100%;font-size:12px;padding:8px;" required>Acceso detectado fuera del perímetro corporativo autorizado (Sospechoso Alto · a ${distanceKm} km del límite).</textarea>
      </form>
    `,
    footerHtml: `
      <button class="btn btn-secondary" data-close>Cancelar</button>
      <button class="btn btn-danger" id="btn-confirm-alert-suspend">🚫 Confirmar Suspensión</button>
    `
  });

  modal.querySelector('#btn-confirm-alert-suspend')?.addEventListener('click', async () => {
    const form = modal.querySelector('#form-suspend-perimeter');
    if (!form.reportValidity()) return;
    const motivo = new FormData(form).get('motivo');

    try {
      await Store.suspendUser(userId, motivo);
      await Store.revokeAllSessions(userId).catch(() => {});
      closeModal();
      toast(`Cuenta @${username} suspendida y sesiones revocadas por seguridad`, 'success');
      loadData();
    } catch (err) {
      toast(err.message || 'No se pudo suspender la cuenta', 'error');
    }
  });
}

async function promptReactivateUserAlert(userId) {
  const ok = await confirmDialog('¿Confirmas reactivar esta cuenta para que pueda volver a iniciar sesión?', {
    title: 'Reactivar Cuenta',
    confirmLabel: 'Reactivar',
    danger: false
  });
  if (!ok) return;

  try {
    await Store.unsuspendUser(userId);
    toast('Cuenta reactivada exitosamente', 'success');
    loadData();
  } catch (err) {
    toast(err.message || 'Error al reactivar cuenta', 'error');
  }
}

/**
 * Función para simular inmediatamente un inicio de sesión fuera de perímetro.
 * Permite probar de inmediato la generación de alertas como "Sospechoso Alto".
 */
export function simulateOutOfRangeLogin() {
  const simulatedCities = [
    { name: 'Trujillo, Perú (Fuera de Rango)', lat: -8.111677, lng: -79.028774, addr: 'Av. España, Trujillo, La Libertad, Perú', ip: '190.235.14.88' },
    { name: 'Arequipa, Perú (Fuera de Rango)', lat: -16.409047, lng: -71.537451, addr: 'Calle Mercaderes, Arequipa, Perú', ip: '181.176.44.12' },
    { name: 'Cusco, Perú (Fuera de Rango)', lat: -13.531950, lng: -71.967463, addr: 'Plaza de Armas, Cusco, Perú', ip: '190.119.82.95' },
    { name: 'Madrid, España (Internacional SOSPECHOSO ALTO)', lat: 40.416775, lng: -3.703790, addr: 'Gran Vía, Madrid, España', ip: '88.26.112.4' }
  ];

  const city = simulatedCities[Math.floor(Math.random() * simulatedCities.length)];
  const dummyUsernames = ['jaranda', 'mrodriguez', 'cflores', 'lquispe', 'vcastillo'];
  const dummyUser = dummyUsernames[Math.floor(Math.random() * dummyUsernames.length)];

  const simItem = {
    id: 'sim_' + Date.now(),
    usuario_id: 99000 + Math.floor(Math.random() * 900),
    username: dummyUser,
    nombre: 'Usuario Prueba',
    apellidos: `(${city.name.split(',')[0]})`,
    latitude: city.lat,
    longitude: city.lng,
    accuracy: 14,
    address: city.addr,
    ip_address: city.ip,
    user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0',
    created_at: new Date().toISOString(),
    usuario_estado: 'activo',
    rol: 'Especialista',
    area: 'Operaciones',
    is_simulation: true
  };

  Store.addSimulatedLocation(simItem);
  toast(`🚨 Simulación agregada: Acceso reportado en ${city.name} como SOSPECHOSO ALTO`, 'error');
  loadData();
}

// Descargar pide 2FA y queda en la auditoría (doc-seguro.js, ISO 27001)
function exportAlertsCsv(alerts) {
  if (!window.QubiraDoc) { alert('No se pudo cargar la verificación en dos pasos. Recarga la página.'); return; }
  window.QubiraDoc.exigir('descargar', { titulo: 'Reporte de alertas perimetrales' }).then(ok => { if (ok) exportAlertsCsvVerificado(alerts); });
}
function exportAlertsCsvVerificado(alerts) {
  if (!alerts || alerts.length === 0) {
    toast('No hay alertas fuera de perímetro para exportar', 'warning');
    return;
  }

  const headers = ['ID', 'Nivel de Riesgo', 'Usuario', 'Nombre', 'Rol', 'Área', 'Latitud', 'Longitud', 'Distancia Fuera (km)', 'IP', 'Dirección', 'Fecha'];
  const rows = alerts.map(a => [
    a.id,
    'SOSPECHOSO ALTO (Fuera de Perímetro)',
    a.username,
    `"${(a.nombre || '')} ${(a.apellidos || '')}"`,
    a.rol || '-',
    a.area || '-',
    a.latitude,
    a.longitude,
    a.distanceOutKm.toFixed(2),
    a.ip_address || '-',
    `"${(a.address || '').replace(/"/g, '""')}"`,
    a.created_at
  ]);

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `QUBIRA_DST_Alertas_Perimetrales_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  toast('Reporte CSV descargado exitosamente', 'success');
}

function getTimeAgo(dateStr) {
  if (!dateStr) return '';
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'Hace instantes';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `Hace ${diffHrs}h`;
  const diffDays = Math.floor(diffHrs / 24);
  return `Hace ${diffDays}d`;
}
