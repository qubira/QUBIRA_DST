import { Store } from './storage.js';
import { icon, escapeHtml, formatDateTime } from './utils.js';
import { toast, openModal, closeModal, confirmDialog } from './ui.js';

/* ============================================================
   Red de empresa — acceso al login sin 2FA desde la red corporativa
   (IP fija de la VPN QUBIRA) con clave corporativa la primera vez y
   rostro las siguientes. Aquí DST registra la red y controla los
   equipos registrados (ISO 27001 A.5.18 derechos de acceso, A.8.20).
   ============================================================ */
let _rows = [];
let _tuIp = '';

export function renderRedEmpresa() {
  const c = document.getElementById('view-red-empresa');
  c.innerHTML = `
    <div class="toolbar">
      <div class="toolbar__filters">
        <span class="cell-sub" id="red-tu-ip">Tu IP actual: …</span>
      </div>
      <button class="btn btn-primary btn-sm" id="red-nueva">${icon('plus')} Nueva red</button>
    </div>
    <div class="table-wrap" style="padding:14px 16px;margin-bottom:14px;font-size:13px;line-height:1.6;color:var(--text-muted)">
      <strong style="color:var(--text)">Cómo funciona:</strong>
      en el login aparece la pestaña <strong>Red de empresa</strong> solo cuando la conexión sale por una IP registrada aquí
      (normalmente la IP fija del servidor de la VPN QUBIRA).
      La <strong>primera vez</strong> que una persona entra en un equipo usa usuario, contraseña y la <strong>clave corporativa</strong>;
      ese equipo queda registrado y la sesión dura hasta que la cierre.
      Las <strong>siguientes veces</strong> usa usuario, contraseña y <strong>rostro</strong>, y la sesión se cierra tras la inactividad máxima.
      Ninguna de las dos pide 2FA. Si la conexión deja de salir por la IP de la red, la sesión se corta.
    </div>
    <div id="red-list"></div>`;
  document.getElementById('red-nueva').addEventListener('click', () => formRed(null));
  load();
}

async function load() {
  const list = document.getElementById('red-list');
  try {
    const data = await Store.getRedes();
    _rows = data.rows || [];
    _tuIp = data.tu_ip || '';
    const ipEl = document.getElementById('red-tu-ip');
    if (ipEl) ipEl.innerHTML = `Tu IP actual: <strong>${escapeHtml(_tuIp || '—')}</strong>${_rows.some(r => r.contiene_tu_ip) ? ' · está dentro de una red registrada' : ''}`;
    renderList();
  } catch (err) {
    if (list) list.innerHTML = `<div class="table-wrap"><div class="empty-state">${icon('alert-triangle')}<p>${escapeHtml(err.message || 'Error al cargar las redes')}</p></div></div>`;
  }
}

function renderList() {
  const list = document.getElementById('red-list');
  if (!list) return;
  if (!_rows.length) {
    list.innerHTML = `<div class="table-wrap"><div class="empty-state">${icon('globe')}<p><strong>Aún no hay redes registradas</strong></p><p>Crea la red con la IP fija de la VPN y una clave corporativa.</p></div></div>`;
    return;
  }
  list.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Red</th><th>IP permitidas</th><th>Inactividad (rostro)</th><th>Equipos</th><th>Sesiones</th><th>Estado</th><th></th></tr></thead>
        <tbody>${_rows.map(rowHtml).join('')}</tbody>
      </table>
    </div>`;
  list.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => formRed(_rows.find(r => r.id === Number(b.dataset.edit)))));
  list.querySelectorAll('[data-equipos]').forEach(b => b.addEventListener('click', () => verEquipos(_rows.find(r => r.id === Number(b.dataset.equipos)))));
  list.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => eliminar(_rows.find(r => r.id === Number(b.dataset.del)))));
}

function rowHtml(r) {
  const ips = (r.ips || []).length
    ? r.ips.map(escapeHtml).join('<br>')
    : '<span style="color:#b45309">Sin control de IP (solo equipo registrado)</span>';
  const inact = r.inactividad_min >= 60 && r.inactividad_min % 60 === 0 ? `${r.inactividad_min / 60} h` : `${r.inactividad_min} min`;
  return `
  <tr>
    <td class="cell-main">${escapeHtml(r.nombre)}${r.notas ? `<div class="cell-sub">${escapeHtml(r.notas)}</div>` : ''}</td>
    <td class="cell-sub">${ips}${r.contiene_tu_ip ? '<div style="color:var(--success);font-weight:600">✓ incluye tu IP</div>' : ''}</td>
    <td class="cell-sub">${inact}</td>
    <td class="cell-sub">${r.equipos_activos}</td>
    <td class="cell-sub">${r.sesiones_activas}</td>
    <td>${r.activa ? '<span class="badge badge-green">Activa</span>' : '<span class="badge badge-red">Desactivada</span>'}</td>
    <td style="white-space:nowrap">
      <button class="btn btn-secondary btn-sm" data-equipos="${r.id}" title="Equipos registrados">${icon('monitor')}</button>
      <button class="btn btn-secondary btn-sm" data-edit="${r.id}" title="Editar">${icon('edit')}</button>
      <button class="btn btn-danger btn-sm" data-del="${r.id}" title="Eliminar">${icon('trash')}</button>
    </td>
  </tr>`;
}

function generarClave() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const n = new Uint32Array(16);
  crypto.getRandomValues(n);
  let s = Array.from(n, x => abc[x % abc.length]).join('');
  if (!/\d/.test(s)) s = s.slice(0, -1) + '7';
  return s.replace(/(.{4})(?=.)/g, '$1-');
}

function formRed(r) {
  const nueva = !r;
  const modal = openModal({
    title: nueva ? 'Nueva red de empresa' : `Editar ${escapeHtml(r.nombre)}`,
    bodyHtml: `
      <form id="red-form" autocomplete="off">
        <div class="field">
          <label>Nombre</label>
          <input type="text" name="nombre" maxlength="80" value="${escapeHtml(r?.nombre || '')}" placeholder="Ej. Oficina principal (VPN QUBIRA)">
        </div>
        <div class="field">
          <label>IP permitidas (una por línea)</label>
          <textarea name="ips" rows="3" placeholder="IP fija del servidor de la VPN, ej. 144.22.33.44">${escapeHtml((r?.ips || []).join('\n'))}</textarea>
          <button type="button" class="btn btn-secondary btn-sm" id="red-usar-ip" style="margin-top:6px">${icon('plus')} Agregar mi IP actual (${escapeHtml(_tuIp || '—')})</button>
          <small style="display:block;color:var(--text-muted);margin-top:6px">Déjalo vacío solo si no hay VPN: entonces cualquiera con la clave podría registrar un equipo desde cualquier lugar.</small>
        </div>
        <div class="field">
          <label>${nueva ? 'Clave corporativa' : 'Nueva clave corporativa (déjala vacía para no cambiarla)'}</label>
          <div style="display:flex;gap:6px">
            <input type="text" name="clave" placeholder="Mínimo 10 caracteres, letras y números" style="flex:1">
            <button type="button" class="btn btn-secondary btn-sm" id="red-generar">Generar</button>
          </div>
          <small style="display:block;color:var(--text-muted);margin-top:6px">Anótala y entrégala en persona. Después de guardar no se puede volver a ver.</small>
        </div>
        <div class="field">
          <label>Cierre por inactividad en ingresos con rostro (minutos)</label>
          <input type="number" name="inactividad_min" min="5" max="720" value="${r?.inactividad_min ?? 120}">
        </div>
        <div class="field" style="display:flex;align-items:center;gap:8px">
          <input type="checkbox" name="activa" id="red-activa" style="width:auto" ${r?.activa === false ? '' : 'checked'}>
          <label for="red-activa" style="margin:0">Red activa</label>
        </div>
        <div class="field">
          <label>Notas (opcional)</label>
          <input type="text" name="notas" maxlength="500" value="${escapeHtml(r?.notas || '')}">
        </div>
      </form>`,
    footerHtml: `
      <button class="btn btn-secondary" data-close>Cancelar</button>
      <button class="btn btn-primary" id="red-guardar">${icon('check-circle')} Guardar</button>`,
  });
  const f = modal.querySelector('#red-form');
  modal.querySelector('#red-usar-ip').addEventListener('click', () => {
    if (!_tuIp) return;
    const lineas = f.ips.value.split(/\s+/).filter(Boolean);
    if (!lineas.includes(_tuIp)) f.ips.value = [...lineas, _tuIp].join('\n');
  });
  modal.querySelector('#red-generar').addEventListener('click', () => { f.clave.value = generarClave(); });
  modal.querySelector('#red-guardar').addEventListener('click', async () => {
    const payload = {
      nombre: f.nombre.value.trim(),
      ips: f.ips.value.split(/[\s,;]+/).filter(Boolean),
      clave: f.clave.value.trim() || undefined,
      inactividad_min: Number(f.inactividad_min.value),
      activa: f.activa.checked,
      notas: f.notas.value.trim() || null,
    };
    try {
      if (nueva) await Store.createRed(payload); else await Store.updateRed(r.id, payload);
      closeModal();
      toast(nueva ? 'Red creada' : 'Red actualizada', 'success');
      load();
    } catch (err) { toast(err.message || 'No se pudo guardar', 'error'); }
  });
}

async function eliminar(r) {
  const ok = await confirmDialog(
    `Se eliminará la red <strong>${escapeHtml(r.nombre)}</strong>, sus ${r.equipos_activos} equipos registrados y se cerrarán sus ${r.sesiones_activas} sesiones abiertas. No se puede deshacer.`,
    { title: 'Eliminar red', confirmLabel: 'Eliminar' });
  if (!ok) return;
  try { await Store.deleteRed(r.id); toast('Red eliminada', 'success'); load(); }
  catch (err) { toast(err.message || 'No se pudo eliminar', 'error'); }
}

function navegador(ua) {
  const s = String(ua || '');
  const nav = /Edg\//.test(s) ? 'Edge' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : 'Navegador';
  const so = /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad/.test(s) ? 'iOS' : /Mac OS/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : '';
  return so ? `${nav} · ${so}` : nav;
}

async function verEquipos(r) {
  const modal = openModal({ title: `Equipos registrados · ${escapeHtml(r.nombre)}`, size: 'lg', bodyHtml: '<p class="cell-sub">Cargando…</p>' });
  const body = modal.querySelector('.modal__body');
  const pintar = async () => {
    try {
      const { rows } = await Store.getRedEquipos(r.id);
      if (!rows.length) { body.innerHTML = '<div class="empty-state"><p>Nadie ha registrado un equipo en esta red todavía.</p></div>'; return; }
      body.innerHTML = `
        <div class="table-wrap"><table>
          <thead><tr><th>Persona</th><th>Equipo</th><th>Registrado</th><th>Último uso</th><th>Estado</th><th></th></tr></thead>
          <tbody>${rows.map(e => `
            <tr>
              <td class="cell-main">${escapeHtml(`${e.nombre || ''} ${e.apellidos || ''}`.trim() || e.username)}<div class="cell-sub">${escapeHtml(e.username)}</div></td>
              <td class="cell-sub">${escapeHtml(navegador(e.user_agent))}</td>
              <td class="cell-sub">${formatDateTime(e.created_at)}<div>${escapeHtml(e.ip_registro || '')}</div></td>
              <td class="cell-sub">${e.ultimo_uso ? formatDateTime(e.ultimo_uso) : '—'}<div>${escapeHtml(e.ultimo_ip || '')}</div></td>
              <td>${e.revocado_en
                ? `<span class="badge badge-red">Revocado</span><div class="cell-sub">${formatDateTime(e.revocado_en)}${e.revocado_por_username ? ' · ' + escapeHtml(e.revocado_por_username) : ''}${e.motivo_revocacion ? '<br>' + escapeHtml(e.motivo_revocacion) : ''}</div>`
                : '<span class="badge badge-green">Activo</span>'}</td>
              <td>${e.revocado_en ? '' : `<button class="btn btn-danger btn-sm" data-revocar="${e.id}">${icon('lock')} Revocar</button>`}</td>
            </tr>`).join('')}</tbody>
        </table></div>
        <p class="cell-sub" style="margin-top:10px">Revocar obliga a esa persona a usar otra vez la clave corporativa en ese equipo y cierra sus sesiones abiertas por esta red.</p>`;
      body.querySelectorAll('[data-revocar]').forEach(b => b.addEventListener('click', async () => {
        const motivo = prompt('Motivo de la revocación (ej. equipo dado de baja, cese, robo):', '');
        if (motivo === null) return;
        try { await Store.revokeRedEquipo(b.dataset.revocar, motivo); toast('Equipo revocado', 'success'); pintar(); load(); }
        catch (err) { toast(err.message || 'No se pudo revocar', 'error'); }
      }));
    } catch (err) {
      body.innerHTML = `<div class="empty-state">${icon('alert-triangle')}<p>${escapeHtml(err.message || 'Error')}</p></div>`;
    }
  };
  pintar();
}
