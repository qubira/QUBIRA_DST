import { Store } from './storage.js';
import { escapeHtml as esc, icon } from './utils.js';

const horaLima = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'medium',
});
const fecha = valor => valor ? horaLima.format(new Date(valor)) : '—';
const perimetros = {
  dentro: 'Dentro del perímetro',
  fuera: 'Fuera del perímetro',
  sin_ubicacion: 'Sin ubicación registrada',
  sin_perimetro: 'Sin perímetro configurado',
};
const cierres = {
  user_closed: 'Cierre de sesión',
  admin_closed: 'Cierre administrativo',
  replaced: 'Reemplazada por otro acceso',
  idle: 'Inactividad',
  network_disabled: 'Red deshabilitada',
  outside_network: 'Salida de la red de empresa',
};

function agrupar(sesiones) {
  const redes = new Map();
  for (const sesion of sesiones) {
    // Sin IP no se puede afirmar que dos equipos compartan red.
    const clave = sesion.ip || 'sin-ip-' + sesion.id;
    if (!redes.has(clave)) redes.set(clave, []);
    redes.get(clave).push(sesion);
  }
  return [...redes.entries()].sort(([, a], [, b]) =>
    b.filter(s => s.perimetro === 'fuera').length - a.filter(s => s.perimetro === 'fuera').length
    || b.filter(s => s.activa).length - a.filter(s => s.activa).length
  );
}

function tarjeta(s) {
  const nombre = [s.nombre, s.apellidos].filter(Boolean).join(' ') || s.username;
  const ubicacion = s.ubicacion;
  const coordenadas = ubicacion && ubicacion.lat.toFixed(5) + ', ' + ubicacion.lng.toFixed(5);
  const mapa = ubicacion && 'https://www.openstreetmap.org/?mlat=' + ubicacion.lat + '&mlon=' + ubicacion.lng + '#map=16/' + ubicacion.lat + '/' + ubicacion.lng;
  return `<article class="mc-sesion ${s.perimetro === 'fuera' ? 'mc-fuera' : ''}">
    <div class="mc-sesion-cab">
      ${icon('monitor')}
      <div><strong>${esc(nombre)}</strong><small>@${esc(s.username)} · ${esc(s.plataforma)}${s.modulo ? ' · ' + esc(s.modulo) : ''}</small></div>
      <span class="mc-insignia ${s.activa ? 'mc-activa' : ''}">${s.activa ? 'Conectado' : 'Desconectado'}</span>
    </div>
    <dl>
      <div><dt>Inicio</dt><dd>${fecha(s.created_at)}</dd></div>
      <div><dt>Fin</dt><dd>${s.activa ? 'En curso' : fecha(s.fin)}${s.fin ? `<small>${esc(cierres[s.revoked_reason] || (s.revoked_reason ? 'Sesión finalizada' : 'Vencimiento'))}</small>` : ''}</dd></div>
      ${s.activa && s.ultima_actividad ? `<div class="mc-actividad"><dt>Última actividad registrada</dt><dd>${fecha(s.ultima_actividad)}</dd></div>` : ''}
    </dl>
    <div class="mc-gps">
      <strong>${esc(perimetros[s.perimetro])}</strong>
      ${ubicacion ? `<small>${ubicacion.direccion ? esc(ubicacion.direccion) + ' · ' : ''}${esc(coordenadas)}${ubicacion.precision != null ? ' · ±' + Math.round(ubicacion.precision) + ' m' : ''}</small><a href="${esc(mapa)}" target="_blank" rel="noopener noreferrer">Ver en el mapa</a>` : ''}
    </div>
  </article>`;
}

function rama(clave, sesiones, abiertos, nuevas) {
  const activas = sesiones.filter(s => s.activa).length;
  const fuera = sesiones.filter(s => s.perimetro === 'fuera').length;
  const ip = sesiones[0].ip;
  const etiquetas = [...new Set(sesiones.map(s => s.red).filter(Boolean))];
  return `<li><details class="mc-red" data-red="${esc(clave)}"${abiertos.has(clave) || nuevas ? ' open' : ''}>
    <summary>
      <span class="mc-red-icono">${icon('globe')}</span>
      <span class="mc-red-titulo"><strong>${ip ? esc(ip) : 'IP sin registrar'}</strong>${etiquetas.length ? `<small>${esc(etiquetas.join(' · '))}</small>` : ''}</span>
      <span class="mc-red-cifras"><span>${sesiones.length} ${sesiones.length === 1 ? 'sesión' : 'sesiones'} · ${activas} activas</span>${fuera ? `<span class="mc-insignia mc-alerta">${fuera} fuera</span>` : ''}</span>
    </summary>
    <div class="mc-equipos">${sesiones.map(tarjeta).join('')}</div>
  </details></li>`;
}

let temporizador;
let generacion = 0;

export function renderMapaConexiones() {
  clearInterval(temporizador);
  const vista = document.getElementById('view-mapa-conexiones');
  const turno = ++generacion;
  vista.innerHTML = `<div class="mc">
    <div class="mc-toolbar">
      <div><h2>Interconexión por IP</h2><p>Las sesiones con la misma IP comparten una salida a internet observada. Las ubicaciones corresponden al GPS registrado por la sesión.</p></div>
      <div class="mc-filtros">
        <label>Sesiones cerradas<select data-mc-dias><option value="1">Últimas 24 horas</option><option value="7">Últimos 7 días</option></select></label>
        <label>Mostrar<select data-mc-filtro><option value="todas">Todas</option><option value="activas">Conectadas</option><option value="fuera">Fuera del perímetro</option></select></label>
        <button class="btn btn-secondary" type="button" data-mc-actualizar>Actualizar</button>
      </div>
    </div>
    <p class="mc-estado" role="status"></p>
    <div data-mc-arbol></div>
  </div>`;
  const dias = vista.querySelector('[data-mc-dias]');
  const filtro = vista.querySelector('[data-mc-filtro]');
  const estado = vista.querySelector('.mc-estado');
  const arbol = vista.querySelector('[data-mc-arbol]');
  const actualizar = vista.querySelector('[data-mc-actualizar]');
  let datos;
  let peticion = 0;
  let enCurso = false;
  const abiertas = new Set();
  const vistas = new Set();

  function pintar() {
    if (!datos) return;
    for (const nodo of arbol.querySelectorAll('details[data-red]')) {
      if (nodo.open) abiertas.add(nodo.dataset.red);
      else abiertas.delete(nodo.dataset.red);
    }
    const sesiones = datos.sesiones.filter(s => filtro.value === 'todas'
      || (filtro.value === 'activas' ? s.activa : s.perimetro === 'fuera'));
    const ramas = agrupar(sesiones);
    const activas = sesiones.filter(s => s.activa).length;
    const fuera = sesiones.filter(s => s.perimetro === 'fuera').length;
    arbol.innerHTML = ramas.length ? `
      <div class="mc-raiz">${icon('globe')}<div><strong>Conexiones de QUBIRA</strong><small>${ramas.length} ramas · ${activas} conectadas · ${fuera} fuera del perímetro</small></div></div>
      <ul class="mc-ramas">${ramas.map(([clave, registros], i) => rama(clave, registros, abiertas, !vistas.has(clave) && i < 3)).join('')}</ul>`
      : '<p class="mc-vacio">No hay sesiones para este filtro.</p>';
    ramas.forEach(([clave]) => vistas.add(clave));
    estado.textContent = 'Hora de Lima · Actualizado ' + fecha(datos.actualizado)
      + (datos.perimetro ? ' · ' + datos.perimetro : ' · Sin perímetro configurado')
      + (datos.limitado ? ' · Se muestran hasta 1 000 sesiones.' : '');
  }

  async function cargar() {
    const actual = ++peticion;
    enCurso = true;
    actualizar.disabled = true;
    if (!datos) estado.textContent = 'Cargando conexiones…';
    try {
      const respuesta = await Store.getMapaConexiones(dias.value);
      if (turno !== generacion || actual !== peticion || !vista.classList.contains('active')) return;
      datos = respuesta;
      pintar();
    } catch (error) {
      if (turno === generacion && actual === peticion) {
        estado.textContent = error.message || 'No se pudo cargar el mapa. Inténtalo de nuevo.';
      }
    } finally {
      if (actual === peticion) { enCurso = false; actualizar.disabled = false; }
    }
  }

  actualizar.addEventListener('click', cargar);
  dias.addEventListener('change', cargar);
  filtro.addEventListener('change', pintar);
  cargar();
  temporizador = setInterval(() => {
    if (!vista.classList.contains('active')) { clearInterval(temporizador); return; }
    if (!document.hidden && !enCurso && !arbol.contains(document.activeElement)) cargar();
  }, 30000);
}
