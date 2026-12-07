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


const porPagina = 6;
const tonos = { verde: '#35d59a', rojo: '#ff637a', gris: '#a2b5ce', azul: '#62b5fc' };

function tono(s) {
  if (s.perimetro === 'fuera') return 'rojo';
  if (!s.activa) return 'gris';
  return s.perimetro === 'dentro' ? 'verde' : 'azul';
}

function grafo(sesiones, pagina, seleccionado) {
  const equipos = sesiones.slice(pagina * porPagina, (pagina + 1) * porPagina);
  const centro = 400;
  const posiciones = equipos.map((s, i) => ({ s, x: (i + 1) * 800 / (equipos.length + 1) }));
  const conexiones = posiciones.map(({ s, x }) =>
    '<path class="mc-enlace mc-trazo-' + tono(s) + '" d="M ' + centro + ' 156 C ' + centro + ' 209 ' + x + ' 178 ' + x + ' 233"/>'
  ).join('');
  const nodos = posiciones.map(({ s, x }) => `<button type="button" class="mc-nodo mc-equipo mc-color-${tono(s)}"
    style="left:${x / 8}%" data-mc-sesion="${esc(s.id)}" aria-pressed="${String(s.id) === seleccionado}">
    <span class="mc-orbe">${icon('monitor')}</span><strong>${esc(s.nombre || s.username)}</strong><small>${esc(s.plataforma)}</small>
  </button>`).join('');
  return `<div class="mc-grafo-scroll"><div class="mc-grafo">
    <svg viewBox="0 0 800 310" preserveAspectRatio="none" aria-hidden="true"><path class="mc-enlace mc-trazo-azul" d="M400 66V114"/>${conexiones}</svg>
    <div class="mc-nodo mc-internet mc-color-azul"><span class="mc-orbe">${icon('globe')}</span><strong>Internet</strong></div>
    <div class="mc-nodo mc-salida mc-color-azul"><span class="mc-orbe">${icon('globe')}</span><strong>${esc(sesiones[0].ip || 'IP sin registrar')}</strong><small>${esc(sesiones[0].red || 'IP de salida observada')}</small></div>
    ${nodos}
  </div></div>`;
}

function tabla(sesiones, seleccionado) {
  return `<table class="mc-tabla"><thead><tr><th>Usuario / equipo</th><th>Inicio</th><th>Fin</th><th>Estado</th></tr></thead><tbody>
  ${sesiones.map(s => `<tr class="${String(s.id) === seleccionado ? 'mc-seleccion' : ''} ${s.perimetro === 'fuera' ? 'mc-fila-fuera' : ''}">
    <th scope="row"><button type="button" data-mc-sesion="${esc(s.id)}" aria-pressed="${String(s.id) === seleccionado}">${esc([s.nombre, s.apellidos].filter(Boolean).join(' ') || s.username)}</button><small>${esc(s.plataforma)}</small></th>
    <td>${fecha(s.created_at)}</td><td>${s.fin ? fecha(s.fin) : '—'}</td>
    <td><span class="mc-punto mc-color-${tono(s)}"></span>${s.activa ? 'Conectado' : 'Desconectado'}<small>${esc(perimetros[s.perimetro])}</small></td>
  </tr>`).join('')}</tbody></table>`;
}

function mapaGeo(contenedor, vacio) {
  const L = window.L;
  if (!L) {
    vacio.textContent = 'Mapa geográfico no disponible. Consulta las coordenadas en el detalle de la sesión.';
    return () => {};
  }
  const mapa = L.map(contenedor, { scrollWheelZoom: false }).setView([-12.06, -77.04], 6);
  const servidor = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/';
  L.tileLayer(servidor + 'World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Esri Dark Canvas', maxNativeZoom: 16, maxZoom: 19,
  }).addTo(mapa);
  L.tileLayer(servidor + 'World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
    maxNativeZoom: 16, maxZoom: 19,
  }).addTo(mapa);
  const marcas = L.layerGroup().addTo(mapa);
  const dibujar = (sesiones, seleccionado, puntos, ajustar) => {
    marcas.clearLayers();
    const coords = [];
    if (puntos.length >= 3) {
      L.polygon(puntos, { color: tonos.verde, weight: 2, dashArray: '5 6', fillOpacity: .08 }).addTo(marcas);
    }
    for (const s of sesiones) {
      if (!s.ubicacion) continue;
      const punto = [s.ubicacion.lat, s.ubicacion.lng];
      coords.push(punto);
      const activo = String(s.id) === seleccionado;
      const marca = L.circleMarker(punto, { radius: activo ? 9 : 5, color: tonos[tono(s)], weight: activo ? 3 : 2, fillOpacity: .75 }).addTo(marcas);
      const etiqueta = document.createElement('span');
      etiqueta.textContent = (s.nombre || s.username) + ' · ' + perimetros[s.perimetro];
      marca.bindTooltip(etiqueta);
      if (activo && ajustar === 'seleccion') mapa.setView(punto, 15);
    }
    vacio.hidden = coords.length > 0;
    vacio.textContent = 'Sin ubicaciones GPS en la rama seleccionada.';
    mapa.invalidateSize();
    if (ajustar === 'rama' && coords.length) mapa.fitBounds(coords, { padding: [26, 26], maxZoom: 14 });
  };
  dibujar.cerrar = () => mapa.remove();
  return dibujar;
}

let temporizador;
let generacion = 0;
let cerrarMapa;

export function renderMapaConexiones() {
  clearInterval(temporizador);
  cerrarMapa?.();
  const vista = document.getElementById('view-mapa-conexiones');
  const turno = ++generacion;
  vista.innerHTML = `<div class="mc">
    <header class="mc-toolbar">
      <div class="mc-titulo">${icon('globe')}<div><h2>Interconexión por IP</h2><p>Sesiones de escritorio por IP pública observada</p></div></div>
      <div class="mc-filtros">
        <label>Sesiones cerradas<select data-mc-dias><option value="1">Últimas 24 horas</option><option value="7">Últimos 7 días</option></select></label>
        <label>Mostrar<select data-mc-filtro><option value="todas">Todas</option><option value="activas">Conectadas</option><option value="fuera">Fuera del perímetro</option></select></label>
        <button class="btn" type="button" data-mc-actualizar>Actualizar</button>
      </div>
    </header>
    <p class="mc-estado" role="status"></p>
    <div class="mc-dashboard">
      <section class="mc-panel mc-topologia">
        <header class="mc-panel-cab"><h3>Topología de conexión</h3><label>IP de salida<select data-mc-red></select></label></header>
        <div class="mc-leyenda">
          <span><i class="mc-punto mc-color-verde"></i>Dentro del perímetro</span>
          <span><i class="mc-punto mc-color-rojo"></i>Fuera del perímetro</span>
          <span><i class="mc-punto mc-color-gris"></i>Desconectado</span>
          <span><i class="mc-punto mc-color-azul"></i>Perímetro sin verificar</span>
        </div>
        <div data-mc-grafo></div>
        <div class="mc-paginacion" data-mc-pagina></div>
        <div class="mc-detalle" data-mc-detalle></div>
      </section>
      <div class="mc-lateral">
        <section class="mc-panel"><header class="mc-panel-cab"><h3>Sesiones de esta IP</h3></header><div class="mc-tabla-wrap" data-mc-tabla></div></section>
        <section class="mc-panel"><header class="mc-panel-cab"><h3>Geolocalización</h3></header><div class="mc-mapa"><div data-mc-mapa aria-label="Mapa de ubicaciones registradas"></div><p data-mc-gps></p></div></section>
        <section class="mc-panel"><header class="mc-panel-cab"><h3>Resumen del filtro</h3></header><div class="mc-resumen" data-mc-resumen></div></section>
      </div>
    </div>
  </div>`;
  const buscar = clave => vista.querySelector('[data-mc-' + clave + ']');
  const dias = buscar('dias'), filtro = buscar('filtro'), red = buscar('red'), actualizar = buscar('actualizar');
  const estado = vista.querySelector('.mc-estado');
  const dibujarMapa = mapaGeo(buscar('mapa'), buscar('gps'));
  cerrarMapa = dibujarMapa.cerrar;
  let datos, sesionesRama = [], puntos = [];
  let seleccion = '', pagina = 0, peticion = 0, enCurso = false;
  const activa = () => turno === generacion && vista.classList.contains('active');

  function pintar(ajustar) {
    if (!datos) return;
    const sesiones = datos.sesiones.filter(s => filtro.value === 'todas'
      || (filtro.value === 'activas' ? s.activa : s.perimetro === 'fuera'));
    const ramas = agrupar(sesiones);
    const anterior = red.value;
    const rama = ramas.find(([clave]) => clave === anterior) || ramas[0];
    red.innerHTML = ramas.map(([clave, rs]) => `<option value="${esc(clave)}">${esc(rs[0].ip || 'IP sin registrar')} · ${rs.length}</option>`).join('');
    red.disabled = !rama;
    if (rama) red.value = rama[0];
    if (!rama || rama[0] !== anterior) { pagina = 0; seleccion = ''; ajustar = 'rama'; }
    sesionesRama = rama?.[1] || [];
    const numPaginas = Math.ceil(sesionesRama.length / porPagina);
    pagina = Math.min(pagina, Math.max(0, numPaginas - 1));
    if (!sesionesRama.some(s => String(s.id) === seleccion)) seleccion = String(sesionesRama[pagina * porPagina]?.id || '');
    const elegida = sesionesRama.find(s => String(s.id) === seleccion);
    buscar('grafo').innerHTML = rama ? grafo(sesionesRama, pagina, seleccion) : '<p class="mc-vacio">No hay sesiones para este filtro.</p>';
    buscar('pagina').innerHTML = numPaginas > 1 ? `<button type="button" data-mc-paso="-1" ${pagina === 0 ? 'disabled' : ''}>Anterior</button><span>${pagina + 1} de ${numPaginas}</span><button type="button" data-mc-paso="1" ${pagina + 1 >= numPaginas ? 'disabled' : ''}>Siguiente</button>` : '';
    buscar('detalle').innerHTML = elegida ? tarjeta(elegida) : '';
    const tablaContenedor = buscar('tabla');
    const desplazamiento = ajustar === 'rama' ? 0 : tablaContenedor.scrollTop;
    tablaContenedor.innerHTML = rama ? tabla(sesionesRama, seleccion) : '<p class="mc-vacio">Sin sesiones para mostrar.</p>';
    tablaContenedor.scrollTop = desplazamiento;
    const dentro = sesiones.filter(s => s.perimetro === 'dentro').length;
    const fuera = sesiones.filter(s => s.perimetro === 'fuera').length;
    const desconectadas = sesiones.filter(s => !s.activa).length;
    buscar('resumen').innerHTML = [[dentro, 'Dentro del perímetro', 'verde'], [fuera, 'Fuera del perímetro', 'rojo'], [desconectadas, 'Desconectadas', 'gris']].map(([n, texto, color]) => `<div><i class="mc-punto mc-color-${color}"></i><strong>${n}</strong><small>${texto}</small></div>`).join('');
    dibujarMapa(sesionesRama, seleccion, puntos, ajustar);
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
      if (!activa() || actual !== peticion) return;
      datos = respuesta;
      pintar();
    } catch (error) {
      if (activa() && actual === peticion) estado.textContent = error.message || 'No se pudo actualizar el mapa.';
    } finally {
      if (actual === peticion) { enCurso = false; actualizar.disabled = false; }
    }
  }

  vista.querySelector('.mc-dashboard').addEventListener('click', e => {
    const equipo = e.target.closest('[data-mc-sesion]');
    if (equipo) {
      seleccion = equipo.dataset.mcSesion;
      const indice = sesionesRama.findIndex(s => String(s.id) === seleccion);
      if (indice < 0) return;
      pagina = Math.floor(indice / porPagina);
      const area = equipo.closest('.mc-tabla-wrap') ? 'tabla' : 'grafo';
      pintar('seleccion');
      const nuevo = [...buscar(area).querySelectorAll('[data-mc-sesion]')].find(b => b.dataset.mcSesion === seleccion);
      nuevo?.focus({ preventScroll: true });
    }
    const paso = e.target.closest('[data-mc-paso]');
    if (paso) {
      pagina += Number(paso.dataset.mcPaso);
      seleccion = '';
      pintar();
      buscar('grafo').querySelector('[data-mc-sesion]')?.focus({ preventScroll: true });
    }
  });
  red.addEventListener('change', () => { pagina = 0; seleccion = ''; pintar('rama'); });
  actualizar.addEventListener('click', cargar);
  dias.addEventListener('change', cargar);
  filtro.addEventListener('change', () => pintar('rama'));
  cargar();
  Store.getGeofence().then(geo => {
    if (!activa() || !Array.isArray(geo?.points)) return;
    puntos = geo.points.map(p => Array.isArray(p) ? p : [p?.lat, p?.lng])
      .filter(p => p[0] != null && p[1] != null && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])));
    dibujarMapa(sesionesRama, seleccion, puntos);
  }).catch(() => {});
  temporizador = setInterval(() => {
    if (!activa()) {
      clearInterval(temporizador);
      cerrarMapa?.();
      cerrarMapa = undefined;
      return;
    }
    if (!document.hidden && !enCurso && !vista.querySelector('.mc-dashboard').contains(document.activeElement)) cargar();
  }, 30000);
}
