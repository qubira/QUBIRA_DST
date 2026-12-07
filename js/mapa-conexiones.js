import { Store } from './storage.js?v=2';
import { escapeHtml as esc, icon } from './utils.js';
import { closeModal, confirmDialog, openModal, toast } from './ui.js';

const horaLima = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'medium',
});
const relojLima = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const diaLima = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric',
});
const fecha = valor => valor ? horaLima.format(new Date(valor)) : '—';
const horaTabla = valor => valor
  ? `<time datetime="${esc(valor)}"><strong>${relojLima.format(new Date(valor))}</strong><small>${diaLima.format(new Date(valor))}</small></time>`
  : '—';
const perimetros = {
  dentro: 'Dentro del perímetro',
  fuera: 'Fuera del perímetro',
  sin_ubicacion: 'Sin ubicación registrada',
  sin_perimetro: 'Sin perímetro configurado',
};
const cierres = {
  user_closed: 'Cierre de sesión',
  admin_closed: 'Cierre administrativo',
  account_suspended: 'Cuenta suspendida',
  replaced: 'Reemplazada por otro acceso',
  idle: 'Inactividad',
  network_disabled: 'Red deshabilitada',
  outside_network: 'Salida de la red de empresa',
};

function agrupar(sesiones) {
  const redes = new Map();
  for (const sesion of sesiones) {
    // Sin IP no se puede afirmar que dos equipos compartan red.
    const clave = claveRed(sesion);
    if (!redes.has(clave)) redes.set(clave, []);
    redes.get(clave).push(sesion);
  }
  return [...redes.entries()].sort(([, a], [, b]) =>
    b.filter(s => s.perimetro === 'fuera').length - a.filter(s => s.perimetro === 'fuera').length
    || b.filter(s => s.activa).length - a.filter(s => s.activa).length
  );
}

function claveRed(sesion) {
  return sesion.ip || 'sin-ip-' + sesion.id;
}

function ramasDeRed(sesiones, registradas = []) {
  const ramas = new Map(agrupar(sesiones).map(([clave, filas]) => [clave, {
    clave, ip: filas[0].ip, nombre: filas[0].red || '', filas, registrada: false,
  }]));
  for (const red of registradas) {
    for (const ip of red.ips || []) {
      const clave = String(ip).toLowerCase();
      const existente = ramas.get(clave);
      if (existente) {
        existente.registrada = true;
        if (!existente.nombre) existente.nombre = red.nombre;
      } else {
        ramas.set(clave, { clave, ip, nombre: red.nombre, filas: [], registrada: true });
      }
    }
  }
  return [...ramas.values()];
}

function modelarRedes(ramas) {
  const porCuenta = new Map();
  const redes = ramas.map(rama => {
    const cuentas = new Map();
    for (const sesion of rama.filas) {
      const clave = String(sesion.usuario_id ?? sesion.username);
      if (!cuentas.has(clave)) cuentas.set(clave, []);
      cuentas.get(clave).push(sesion);
      if (!porCuenta.has(clave)) porCuenta.set(clave, new Map());
      if (rama.ip) porCuenta.get(clave).set(rama.clave, rama.ip);
    }
    return { ...rama, cuentas };
  });
  return { redes, porCuenta };
}

function enlacesCuenta(porCuenta, id, actual) {
  const otras = [...porCuenta.get(id)].filter(([red]) => red !== actual);
  return otras.length ? '<div class="mc-saltos"><span>También conectada desde</span>' + otras.map(([red, ip]) =>
    '<button type="button" data-mc-salto="' + esc(JSON.stringify([red, id])) + '">' + esc(ip) + '</button>').join('') + '</div>' : '';
}

function raizInternet(redes) {
  return '<div class="mc-redes-raiz">' + icon('globe') + '<strong>Internet</strong><small>' + redes.length + ' ramas</small></div>';
}

function topologiaRedes({ redes, porCuenta }, cerradas) {
  if (!redes.length) return '<p class="mc-vacio">No hay conexiones para estos filtros.</p>';
  const grupos = redes.map(rama => {
    const clave = JSON.stringify(['red', rama.clave]);
    const cuentas = [...rama.cuentas].map(([id, sesiones]) => {
      const nodo = JSON.stringify([rama.clave, id]);
      const historial = [...sesiones].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      return '<li><details class="mc-arbol-cuenta" data-mc-nodo="' + esc(nodo) + '"' + (cerradas.has(nodo) ? '' : ' open') + '>'
        + '<summary><span>' + esc(nombreSesion(historial[0])) + '</span><small>@' + esc(historial[0].username) + ' · ' + historial.length + (historial.length === 1 ? ' sesión' : ' sesiones') + '</small></summary>'
        + enlacesCuenta(porCuenta, id, rama.clave) + '<ol class="mc-arbol-sesiones">' + historial.map(nodoSesion).join('') + '</ol></details></li>';
    }).join('');
    return '<li><details class="mc-arbol-ip" data-mc-nodo="' + esc(clave) + '"' + (cerradas.has(clave) ? '' : ' open') + '>'
      + '<summary><span>' + esc(rama.ip || 'IP sin registrar') + '</span><small>' + esc(rama.nombre || 'IP de salida observada')
      + ' · ' + rama.filas.length + (rama.filas.length === 1 ? ' sesión' : ' sesiones') + (rama.registrada ? ' · Registrada' : '') + '</small></summary>'
      + (cuentas ? '<ul class="mc-arbol-cuentas">' + cuentas + '</ul>' : '<p class="mc-vacio">Sin sesiones para este periodo.</p>') + '</details></li>';
  }).join('');
  return '<div class="mc-arbol-scroll" tabindex="0" aria-label="Ramas de conexión"><div class="mc-arbol">'
    + raizInternet(redes)
    + '<ul class="mc-arbol-ips">' + grupos + '</ul></div></div>';
}

const cuentasPorAnillo = 10;
const centroRadial = { x: 280, y: 175 };
const iconoRed = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13h16v7H4zm4 4h.01m4 0h.01m4 0h.01M7 9a8 8 0 0 1 10 0m-8 2a4 4 0 0 1 6 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function posicionRadial(i, total) {
  const angulo = total === 1 ? Math.PI / 2 : (2 * Math.PI * i / total) - Math.PI / 2 + Math.PI / total;
  return { x: centroRadial.x + Math.cos(angulo) * 211, y: centroRadial.y + Math.sin(angulo) * 128 };
}

function lienzoRadial(ip, nodos, seleccion, atributo, resumen) {
  return `<div class="mc-radial-lienzo">
    <svg viewBox="0 0 560 365" preserveAspectRatio="none" aria-hidden="true">
      <ellipse cx="280" cy="175" rx="211" ry="128" class="mc-radial-guia"/>
      ${resumen ? '<ellipse cx="280" cy="175" rx="164" ry="96" class="mc-radial-guia-interior"/>' : ''}
      <path d="M280 0V175" class="mc-enlace mc-trazo-azul mc-radial-internet-line"/>
      ${nodos.map(n => `<line x1="280" y1="175" x2="${n.x}" y2="${n.y}" class="mc-enlace mc-trazo-${tono(n.sesion)}"/>`).join('')}
    </svg>
    <div class="mc-radial-centro"><span>${iconoRed}</span><strong>${esc(ip || 'Sin IP')}</strong><small>${resumen || 'Salida a Internet'}</small></div>
    ${nodos.map(n => `<button type="button" class="mc-radial-nodo mc-color-${tono(n.sesion)}" style="left:${n.x / 5.6}%;top:${n.y / 3.65}%"
      ${atributo}="${esc(n.clave)}" aria-pressed="${seleccion === n.clave}" title="${esc(nombreSesion(n.sesion))}"
      aria-label="${esc(nombreSesion(n.sesion))} · ${esc(n.etiqueta)} · ${n.sesion.activa ? 'Conectado' : 'Desconectado'} · ${esc(perimetros[n.sesion.perimetro])}">
      <span class="mc-radial-orbe">${icon('monitor')}</span>
      ${resumen ? `<span class="mc-nodo-ficha"><strong>${esc(nombreSesion(n.sesion))}</strong>
        <small>${esc(n.etiqueta)}${n.sesion.created_at ? ' · ' + relojLima.format(new Date(n.sesion.created_at)) : ''}</small>
        <span class="mc-nodo-estado"><i class="mc-punto"></i>${n.sesion.activa ? 'Conectado' : 'Desconectado'}</span>
        ${n.sesion.perimetro === 'fuera' ? '<span class="mc-nodo-alerta">Fuera del perímetro</span>' : ''}
      </span>` : `<strong>${esc(nombreSesion(n.sesion))}</strong><small>${esc(n.etiqueta)}</small>`}</button>`).join('')}
    ${!nodos.length ? '<p class="mc-radial-vacio">Sin sesiones para este periodo</p>' : ''}
  </div>`;
}

function diagramaRadial({ redes }, paginas, seleccion) {
  if (!redes.length) return '<p class="mc-vacio">No hay conexiones para estos filtros.</p>';
  return `<div class="mc-arbol-scroll mc-radial-scroll" tabindex="0" aria-label="Diagrama de las redes">
    <div class="mc-arbol">${raizInternet(redes)}<ul class="mc-arbol-ips mc-radial-ips">${redes.map(rama => {
      const cuentas = [...rama.cuentas];
      const total = Math.max(1, Math.ceil(cuentas.length / cuentasPorAnillo));
      const pagina = Math.min(paginas.get(rama.clave) || 0, total - 1);
      const visibles = cuentas.slice(pagina * cuentasPorAnillo, (pagina + 1) * cuentasPorAnillo);
      const nodos = visibles.map(([id, sesiones], i) => {
        const sesion = sesiones.find(s => s.activa && s.perimetro === 'fuera') || sesiones.find(s => s.activa) || sesiones[0];
        return { clave: JSON.stringify([rama.clave, id]), sesion, etiqueta: sesiones.length + (sesiones.length === 1 ? ' sesión' : ' sesiones'), ...posicionRadial(i, visibles.length) };
      });
      return `<li class="mc-radial-red" data-mc-radial-red="${esc(rama.clave)}">
        <div class="mc-radial-cab"><strong>${esc(rama.ip || 'IP sin registrar')}</strong><small>${esc(rama.nombre || (rama.registrada ? 'Red registrada' : 'IP observada'))} · ${cuentas.length} ${cuentas.length === 1 ? 'cuenta' : 'cuentas'} · ${rama.filas.length} ${rama.filas.length === 1 ? 'sesión' : 'sesiones'}</small></div>
        ${lienzoRadial(rama.ip, nodos, seleccion, 'data-mc-radial-cuenta')}
        ${total > 1 ? `<div class="mc-paginacion mc-radial-pagina"><button type="button" data-mc-radial-pagina="${esc(rama.clave)}" data-pagina="${pagina - 1}" ${pagina === 0 ? 'disabled' : ''}>Anterior</button><span>${pagina + 1} de ${total}</span><button type="button" data-mc-radial-pagina="${esc(rama.clave)}" data-pagina="${pagina + 1}" ${pagina + 1 >= total ? 'disabled' : ''}>Siguiente</button></div>` : ''}
      </li>`;
    }).join('')}</ul></div></div>`;
}

function detalleRadial({ redes, porCuenta }, seleccion) {
  if (!seleccion) return '<p class="mc-vacio">Selecciona una cuenta para ver sus sesiones y otras IP.</p>';
  const [red, id] = JSON.parse(seleccion);
  const rama = redes.find(r => r.clave === red);
  const sesiones = rama?.cuentas.get(id);
  if (!sesiones?.length) return '<p class="mc-vacio">La cuenta seleccionada está fuera del filtro actual.</p>';
  return `<div class="mc-radial-ficha"><header><strong>${esc(nombreSesion(sesiones[0]))}</strong><small>${esc(rama.ip || 'Sin IP')} · ${sesiones.length} ${sesiones.length === 1 ? 'sesión' : 'sesiones'}</small></header>
    ${enlacesCuenta(porCuenta, id, red)}<ol class="mc-arbol-sesiones">${[...sesiones].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).map(nodoSesion).join('')}</ol></div>`;
}

function nodoSesion(s) {
  const ubicacion = s.ubicacion;
  const sitio = ubicacion ? ubicacion.direccion || ubicacion.lat.toFixed(5) + ', ' + ubicacion.lng.toFixed(5) : '';
  return '<li class="mc-arbol-sesion mc-color-' + tono(s) + '"><div class="mc-arbol-sesion-cab">'
    + '<strong>' + esc(s.plataforma) + (s.modulo ? ' · ' + esc(s.modulo) : '') + '</strong><span class="mc-estado-sesion"><i class="mc-punto"></i>'
    + (s.activa ? 'Conectado' : 'Desconectado') + '</span></div>'
    + '<dl><dt>Inicio</dt><dd>' + fecha(s.created_at) + '</dd><dt>Fin</dt><dd>' + (s.activa ? 'En curso' : fecha(s.fin)) + '</dd></dl>'
    + '<small>' + esc(perimetros[s.perimetro]) + (sitio ? ' · ' + esc(sitio) : '') + '</small></li>';
}

function tarjeta(s) {
  const nombre = [s.nombre, s.apellidos].filter(Boolean).join(' ') || s.username;
  const ubicacion = s.ubicacion;
  const coordenadas = ubicacion && ubicacion.lat.toFixed(5) + ', ' + ubicacion.lng.toFixed(5);
  const mapa = ubicacion && 'https://www.openstreetmap.org/?mlat=' + ubicacion.lat + '&mlon=' + ubicacion.lng + '#map=16/' + ubicacion.lat + '/' + ubicacion.lng;
  return `<article class="mc-sesion ${s.perimetro === 'fuera' ? 'mc-fuera' : ''}">
    <div class="mc-sesion-cab">
      <span class="mc-equipo-icono">${icon('monitor')}</span>
      <div><strong>${esc(nombre)}</strong><small>@${esc(s.username)} · ${esc(s.plataforma)}${s.modulo ? ' · ' + esc(s.modulo) : ''}</small></div>
      ${s.sesion_actual ? '<span class="mc-insignia mc-activa">Sesión actual</span>' : ''}
      ${s.suspendida_en ? '<span class="mc-insignia mc-suspendida">Cuenta suspendida</span>' : ''}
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
    ${(s.activa && s.sesion_actual === false) || (s.cuenta_propia === false && s.usuario_id && !s.suspendida_en) ? `<div class="mc-acciones">
      <span>Acciones de seguridad</span><div>
      ${s.activa && s.sesion_actual === false ? `<button type="button" class="btn btn-secondary" data-mc-cerrar-sesion>${icon('logout')} Cerrar sesión</button>` : ''}
      ${s.cuenta_propia === false && s.usuario_id && !s.suspendida_en ? `<button type="button" class="btn btn-danger" data-mc-suspender>${icon('lock')} Suspender cuenta</button>` : ''}
      </div>
    </div>` : ''}
  </article>`;
}

function abrirSuspension(sesion, alConfirmar) {
  const modal = openModal({
    title: 'Suspender cuenta',
    size: 'sm',
    bodyHtml: `<p>Se cerrarán las sesiones abiertas de <strong>${esc(nombreSesion(sesion))}</strong>. La cuenta quedará bloqueada hasta que se reactive desde Usuarios.</p>
      <form id="mc-suspender-form"><div class="field"><label for="mc-suspender-motivo">Motivo de la suspensión</label>
      <textarea id="mc-suspender-motivo" name="motivo" rows="3" maxlength="500" required></textarea></div><p role="alert" data-mc-error></p></form>`,
    footerHtml: '<button type="button" class="btn btn-secondary" data-close>Cancelar</button><button type="submit" class="btn btn-danger" form="mc-suspender-form">Suspender cuenta</button>',
  });
  const form = modal.querySelector('form');
  const motivo = form.elements.motivo;
  const error = modal.querySelector('[data-mc-error]');
  const boton = modal.querySelector('[type="submit"]');
  motivo.focus();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (boton.disabled) return;
    const texto = motivo.value.trim();
    if (!texto) { error.textContent = 'Indica el motivo de la suspensión.'; motivo.focus(); return; }
    boton.disabled = true;
    error.textContent = '';
    try {
      const resultado = await Store.suspendUser(sesion.usuario_id, texto);
      if (modal.isConnected) closeModal();
      alConfirmar(resultado);
    } catch (err) {
      if (modal.isConnected) error.textContent = err.message || 'No se pudo suspender la cuenta.';
      else toast(esc(err.message || 'No se pudo suspender la cuenta.'), 'error');
    } finally { boton.disabled = false; }
  });
}


const porPagina = 6;
const tonos = { verde: '#087e59', rojo: '#ca2646', gris: '#617491', azul: '#2469d1' };

function nombreSesion(s) {
  return [s.nombre, s.apellidos].filter(Boolean).join(' ') || s.username;
}

function buscarSesiones(sesiones, filtro, texto) {
  const normalizar = valor => String(valor ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const palabras = normalizar(texto).trim().split(/\s+/).filter(Boolean);
  return sesiones.filter(s => {
    const coincideEstado = filtro === 'todas' || (filtro === 'activas' && s.activa)
      || (filtro === 'cerradas' && !s.activa) || (filtro === 'fuera' && s.perimetro === 'fuera');
    const contenido = normalizar([nombreSesion(s), s.username, s.ip, s.red, s.plataforma, s.modulo, s.ubicacion?.direccion].join(' '));
    return coincideEstado && palabras.every(palabra => contenido.includes(palabra));
  });
}

function duracion(s, corte) {
  const minutos = Math.floor((new Date(s.fin || corte) - new Date(s.created_at)) / 60000);
  if (!Number.isFinite(minutos) || minutos < 0) return '—';
  const horas = Math.floor(minutos / 60);
  return horas ? horas + ' h ' + minutos % 60 + ' min' : minutos + ' min';
}

function csvSesiones(sesiones, corte) {
  const celda = valor => {
    const texto = String(valor ?? '');
    const seguro = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(texto) ? "'" + texto : texto;
    return '"' + seguro.replaceAll('"', '""') + '"';
  };
  return [
    ['Usuario', 'Cuenta', 'IP', 'Equipo', 'Inicio (Lima)', 'Fin (Lima)', 'Duración', 'Estado', 'Perímetro', 'Ubicación registrada'],
    ...sesiones.map(s => [nombreSesion(s), s.username, s.ip, s.plataforma, fecha(s.created_at), s.fin ? fecha(s.fin) : '',
      duracion(s, corte), s.activa ? 'Conectado' : 'Desconectado', perimetros[s.perimetro],
      s.ubicacion ? s.ubicacion.direccion || s.ubicacion.lat + ', ' + s.ubicacion.lng : '']),
  ].map(fila => fila.map(celda).join(',')).join('\r\n');
}

function tono(s) {
  if (s.perimetro === 'fuera') return 'rojo';
  if (!s.activa) return 'gris';
  return s.perimetro === 'dentro' ? 'verde' : 'azul';
}

function grafo(sesiones, pagina, seleccionado) {
  const equipos = sesiones.slice(pagina * porPagina, (pagina + 1) * porPagina);
  const nodos = equipos.map((sesion, i) => ({
    clave: String(sesion.id), sesion, etiqueta: sesion.plataforma || 'Equipo', ...posicionRadial(i, equipos.length),
  }));
  const activas = sesiones.filter(s => s.activa).length;
  const resumen = activas + (activas === 1 ? ' sesión activa' : ' sesiones activas');
  return `<div class="mc-radial-principal">
    <div class="mc-redes-raiz">${icon('globe')}<strong>Internet</strong></div>
    ${lienzoRadial(sesiones[0].ip, nodos, seleccionado, 'data-mc-sesion', resumen)}
  </div>`;
}

function tabla(sesiones, seleccionado) {
  return `<table class="mc-tabla"><thead><tr><th>Usuario / equipo</th><th>Inicio</th><th>Fin</th><th>Estado y ubicación</th></tr></thead><tbody>
  ${sesiones.map(s => `<tr class="${String(s.id) === seleccionado ? 'mc-seleccion' : ''} ${s.perimetro === 'fuera' ? 'mc-fila-fuera' : ''}">
    <th scope="row"><button type="button" data-mc-sesion="${esc(s.id)}" aria-pressed="${String(s.id) === seleccionado}">${esc([s.nombre, s.apellidos].filter(Boolean).join(' ') || s.username)}</button><small>${esc(s.plataforma)}</small></th>
    <td>${horaTabla(s.created_at)}</td><td>${horaTabla(s.fin)}</td>
    <td><span class="mc-estado-sesion mc-color-${tono(s)}"><i class="mc-punto"></i>${s.activa ? 'Conectado' : 'Desconectado'}</span><small>${esc(perimetros[s.perimetro])}</small>${s.ubicacion?.direccion ? `<small>${esc(s.ubicacion.direccion)}</small>` : ''}</td>
  </tr>`).join('')}</tbody></table>`;
}

function registro(sesiones, corte) {
  if (!sesiones.length) return '<p class="mc-vacio">No hay conexiones para estos filtros.</p>';
  const recientes = [...sesiones].sort((a, b) => new Date(b.fin || b.created_at) - new Date(a.fin || a.created_at)).slice(0, 12);
  return `<table class="mc-tabla"><thead><tr><th>Último evento</th><th>Usuario</th><th>IP de salida</th><th>Estado</th><th>Duración</th></tr></thead><tbody>
    ${recientes.map(s => `<tr class="${s.perimetro === 'fuera' ? 'mc-fila-fuera' : ''}"><td>${horaTabla(s.fin || s.created_at)}<small>${s.fin ? 'Fin de sesión' : 'Inicio de sesión'}</small></td><th scope="row">${esc(nombreSesion(s))}<small>${esc(s.plataforma)}</small></th><td>${esc(s.ip || 'Sin IP')}</td><td><span class="mc-estado-sesion mc-color-${tono(s)}"><i class="mc-punto"></i>${s.activa ? 'Conectado' : 'Desconectado'}</span></td><td>${duracion(s, corte)}</td></tr>`).join('')}
  </tbody></table>`;
}

function mapaGeo(contenedor, vacio) {
  const L = window.L;
  if (!L) {
    vacio.textContent = 'Mapa geográfico no disponible. Consulta las coordenadas en el detalle de la sesión.';
    return () => {};
  }
  const mapa = L.map(contenedor, { scrollWheelZoom: false }).setView([-12.06, -77.04], 6);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors', maxZoom: 19,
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
  vista.innerHTML = `<div class="mc" id="mc-explorador">
    <header class="mc-toolbar">
      <div class="mc-titulo">${icon('globe')}<div><h2>Interconexión por IP</h2><p>Sesiones de escritorio por IP pública observada</p></div></div>
      <div class="mc-filtros">
        <label>Buscar<input type="search" data-mc-buscar placeholder="Usuario, equipo o IP"></label>
        <label>Periodo<select data-mc-dias><option value="hoy">Hoy · Lima</option><option value="1" selected>Últimas 24 horas</option><option value="7">Últimos 7 días</option><option value="30">Últimos 30 días</option><option value="todo">Todo el historial</option></select></label>
        <label>Mostrar<select data-mc-filtro><option value="todas">Todas</option><option value="activas">Conectadas</option><option value="cerradas">Desconectadas</option><option value="fuera">Fuera del perímetro</option></select></label>
        <button class="btn" type="button" data-mc-actualizar>Actualizar</button>
        <button class="btn" type="button" data-mc-salir-ampliado hidden>${icon('close')} Salir del detalle</button>
      </div>
    </header>
    <div class="mc-indicadores" data-mc-indicadores></div>
    <div class="mc-monitor">
      <span class="mc-en-vivo" data-mc-vivo role="status"><i></i><span>Conectando</span></span>
      <p class="mc-estado"></p>
      <span class="mc-cadencia">Actualización cada 5 s</span>
    </div>
    <section class="mc-panel mc-vista-redes" data-mc-vista-redes hidden>
      <header class="mc-panel-cab mc-radial-toolbar">
        <div class="mc-radial-vistas" role="group" aria-label="Vista de topología">
          <button type="button" data-mc-vista="radial" aria-pressed="true">Vista de red</button><button type="button" data-mc-vista="arbol" aria-pressed="false">Historial ramificado</button>
        </div>
        <div class="mc-radial-zoom" data-mc-radial-zoom role="group" aria-label="Zoom del diagrama">
          <button type="button" data-mc-zoom="-1" aria-label="Alejar">−</button><button type="button" data-mc-zoom="0" aria-label="Restablecer zoom">100%</button><button type="button" data-mc-zoom="1" aria-label="Acercar">+</button>
        </div>
      </header>
      <div class="mc-leyenda">
        <span><i class="mc-punto mc-color-verde"></i>Dentro del perímetro</span><span><i class="mc-punto mc-color-rojo"></i>Fuera del perímetro</span><span><i class="mc-punto mc-color-gris"></i>Desconectado</span><span><i class="mc-punto mc-color-azul"></i>Perímetro sin verificar</span>
      </div>
      <nav class="mc-radial-redes" data-mc-radial-redes aria-label="Ir a una IP"></nav>
      <div data-mc-redes></div><aside data-mc-radial-detalle></aside>
      <div class="mc-arbol-pie"><button type="button" class="btn btn-secondary" data-mc-mas-historial hidden>Cargar más sesiones</button><span data-mc-estado-historial role="status"></span></div>
    </section>
    <div class="mc-dashboard">
      <section class="mc-panel mc-topologia">
        <header class="mc-panel-cab"><h3>Topología de conexión</h3><div class="mc-control-topologia"><label>IP de salida<select data-mc-red></select></label><button class="btn" type="button" data-mc-ampliar aria-expanded="false" aria-controls="mc-explorador">${icon('eye')} Más detalle</button></div></header>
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
    <section class="mc-panel mc-registro"><header class="mc-panel-cab"><h3>Registro reciente de conexiones</h3><button type="button" class="btn" data-mc-exportar disabled>Exportar CSV</button></header><div class="mc-tabla-wrap" data-mc-registro></div></section>
  </div>`;
  const buscar = clave => vista.querySelector('[data-mc-' + clave + ']');
  const dias = buscar('dias'), filtro = buscar('filtro'), red = buscar('red'), actualizar = buscar('actualizar');
  const estado = vista.querySelector('.mc-estado');
  const explorador = vista.querySelector('.mc');
  const ampliar = buscar('ampliar'), salirAmpliado = buscar('salir-ampliado');
  const dibujarMapa = mapaGeo(buscar('mapa'), buscar('gps'));
  cerrarMapa = dibujarMapa.cerrar;
  let datos, sesionesRama = [], visibles = [], puntos = [];
  let seleccion = '', pagina = 0, peticion = 0, enCurso = false;
  let firma = '', opcionesRed = '', registroAnterior = '';
  let cerrando = false;
  let ampliado = false;
  let claveSeleccionada = '';
  let periodoAnterior = '1';
  let cursorHistorial = null;
  let cargoHistorial = false;
  let cargandoHistorial = false;
  let versionHistorial = 0;
  const adicionales = new Map();
  const paginasRadiales = new Map();
  let vistaTopologia = 'radial', seleccionRadial = '', zoomRadial = 100;
  const activa = () => turno === generacion && vista.classList.contains('active');

  function mostrarEstado(disponible) {
    const badge = buscar('vivo');
    badge.classList.toggle('mc-en-vivo-error', !disponible);
    const texto = disponible ? 'En vivo' : 'Reconectando';
    if (badge.lastElementChild.textContent !== texto) badge.lastElementChild.textContent = texto;
  }

  function mostrarActualizacion() {
    estado.textContent = 'Última actualización ' + relojLima.format(new Date(datos.actualizado)) + ' · Hora de Lima'
      + (datos.perimetro ? ' · ' + datos.perimetro : ' · Sin perímetro configurado')
      + (datos.limitado && !ampliado ? ' · Se muestran hasta 1 000 sesiones.' : '');
  }

  function pintarRegistro() {
    const html = registro(visibles, datos.actualizado);
    if (html === registroAnterior) return;
    const panel = buscar('registro');
    const posicion = panel.scrollTop;
    panel.innerHTML = html;
    panel.scrollTop = posicion;
    registroAnterior = html;
  }

  function pintarArbol() {
    const panel = buscar('redes');
    const scroll = panel.firstElementChild?.scrollLeft || 0;
    const cerradas = new Set([...panel.querySelectorAll('details:not([open])')].map(n => n.dataset.mcNodo));
    const sesiones = new Map(adicionales);
    for (const s of datos.sesiones) sesiones.set(String(s.id), s);
    const filas = buscarSesiones([...sesiones.values()], filtro.value, buscar('buscar').value);
    const modelo = modelarRedes(ramasDeRed(filas, datos.redes_registradas));
    const radial = vistaTopologia === 'radial';
    panel.innerHTML = radial ? diagramaRadial(modelo, paginasRadiales, seleccionRadial) : topologiaRedes(modelo, cerradas);
    panel.style.setProperty('--mc-zoom', zoomRadial / 100);
    const redesRapidas = buscar('radial-redes');
    redesRapidas.hidden = !radial || modelo.redes.length < 2;
    redesRapidas.innerHTML = radial ? modelo.redes.map(r => `<button type="button" data-mc-ir-red="${esc(r.clave)}">${esc(r.ip || 'Sin IP')}</button>`).join('') : '';
    buscar('radial-detalle').hidden = !radial;
    buscar('radial-detalle').innerHTML = radial ? detalleRadial(modelo, seleccionRadial) : '';
    if (panel.firstElementChild) panel.firstElementChild.scrollLeft = scroll;
    buscar('mas-historial').hidden = !cursorHistorial;
    buscar('mas-historial').disabled = cargandoHistorial;
  }

  function pintar(ajustar) {
    if (!datos) return;
    if (ampliado) {
      pintarArbol();
      mostrarActualizacion();
      return;
    }
    const foco = document.activeElement;
    const grupoFoco = ['grafo', 'tabla', 'pagina'].find(clave => buscar(clave).contains(foco));
    const sesionFoco = foco?.dataset?.mcSesion;
    const pasoFoco = foco?.dataset?.mcPaso;
    const sesiones = buscarSesiones(datos.sesiones, filtro.value, buscar('buscar').value);
    visibles = sesiones;
    const ramas = ramasDeRed(sesiones);
    const anterior = claveSeleccionada;
    const rama = ramas.find(r => r.clave === anterior) || ramas[0];
    const opciones = ramas.map(r => `<option value="${esc(r.clave)}">${esc(r.ip || 'IP sin registrar')} · ${r.filas.length}</option>`).join('');
    if (opciones !== opcionesRed) { red.innerHTML = opciones; opcionesRed = opciones; }
    red.disabled = !rama;
    claveSeleccionada = rama?.clave || '';
    if (rama) red.value = rama.clave;
    if (!rama || rama.clave !== anterior) { pagina = 0; seleccion = ''; ajustar = 'rama'; }
    sesionesRama = rama?.filas || [];
    const numPaginas = Math.ceil(sesionesRama.length / porPagina);
    pagina = Math.min(pagina, Math.max(0, numPaginas - 1));
    const indiceSeleccionado = sesionesRama.findIndex(s => String(s.id) === seleccion);
    if (indiceSeleccionado === -1) seleccion = String(sesionesRama[pagina * porPagina]?.id || '');
    else pagina = Math.floor(indiceSeleccionado / porPagina);
    const elegida = sesionesRama.find(s => String(s.id) === seleccion);
    buscar('grafo').innerHTML = sesionesRama.length ? grafo(sesionesRama, pagina, seleccion) : '<p class="mc-vacio">No hay sesiones registradas en esta IP para el periodo y los filtros elegidos.</p>';
    buscar('pagina').innerHTML = numPaginas > 1 ? `<button type="button" data-mc-paso="-1" ${pagina === 0 ? 'disabled' : ''}>Anterior</button><span>${pagina + 1} de ${numPaginas}</span><button type="button" data-mc-paso="1" ${pagina + 1 >= numPaginas ? 'disabled' : ''}>Siguiente</button>` : '';
    buscar('detalle').innerHTML = elegida ? tarjeta(elegida) : '';
    const tablaContenedor = buscar('tabla');
    const desplazamiento = ajustar === 'rama' ? 0 : tablaContenedor.scrollTop;
    tablaContenedor.innerHTML = sesionesRama.length ? tabla(sesionesRama, seleccion) : '<p class="mc-vacio">Sin sesiones para mostrar.</p>';
    tablaContenedor.scrollTop = desplazamiento;
    const dentro = sesiones.filter(s => s.perimetro === 'dentro').length;
    const fuera = sesiones.filter(s => s.perimetro === 'fuera').length;
    const desconectadas = sesiones.filter(s => !s.activa).length;
    buscar('indicadores').innerHTML = [[sesiones.length, 'Sesiones', 'azul', 'monitor'], [sesiones.length - desconectadas, 'Conectadas', 'verde', 'globe'], [desconectadas, 'Desconectadas', 'gris', 'clock'], [fuera, 'Fuera del perímetro', 'rojo', 'map-pin']].map(([n, texto, color, signo]) =>
      `<div class="mc-indicador mc-color-${color}"><span>${icon(signo)}</span><div><small>${texto}</small><strong>${n}</strong></div></div>`).join('');
    buscar('resumen').innerHTML = [[dentro, 'Dentro del perímetro', 'verde'], [fuera, 'Fuera del perímetro', 'rojo'], [desconectadas, 'Desconectadas', 'gris']].map(([n, texto, color]) => `<div><i class="mc-punto mc-color-${color}"></i><strong>${n}</strong><small>${texto}</small></div>`).join('');
    dibujarMapa(sesionesRama, seleccion, puntos, ajustar);
    pintarRegistro();
    buscar('exportar').disabled = !sesiones.length;
    mostrarActualizacion();
    if (grupoFoco && !ajustar) {
      const botones = buscar(grupoFoco).querySelectorAll('button');
      const mismo = [...botones].find(b => sesionFoco ? b.dataset.mcSesion === sesionFoco : b.dataset.mcPaso === pasoFoco);
      mismo?.focus({ preventScroll: true });
    }
  }

  async function cargar(automatica = false) {
    const actual = ++peticion;
    enCurso = true;
    if (!automatica) actualizar.disabled = true;
    if (!datos) estado.textContent = 'Cargando conexiones…';
    try {
      const respuesta = await Store.getMapaConexiones(dias.value, ampliado ? 'inicio' : undefined);
      if (!activa() || actual !== peticion) return;
      datos = respuesta;
      if (ampliado && !cargoHistorial) cursorHistorial = datos.siguiente;
      const nuevaFirma = JSON.stringify([datos.sesiones, datos.redes_registradas, datos.limitado, datos.siguiente]);
      if (nuevaFirma !== firma) {
        firma = nuevaFirma;
        pintar();
      } else {
        mostrarActualizacion();
        if (!ampliado) pintarRegistro();
      }
      mostrarEstado(true);
    } catch (error) {
      if (activa() && actual === peticion) {
        mostrarEstado(false);
        estado.textContent = error.message || 'No se pudo actualizar el mapa.';
      }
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
  buscar('detalle').addEventListener('click', async e => {
    const accion = e.target.closest('[data-mc-cerrar-sesion],[data-mc-suspender]');
    if (!accion || cerrando) return;
    const sesion = sesionesRama.find(s => String(s.id) === seleccion);
    if (!sesion) return;
    if (accion.hasAttribute('data-mc-suspender')) {
      if (sesion.cuenta_propia !== false || !sesion.usuario_id || sesion.suspendida_en) return;
      abrirSuspension(sesion, resultado => {
        toast('Cuenta suspendida. Sesiones cerradas: ' + (Number(resultado.cerradas) || 0) + '.', 'success');
        if (activa()) cargar();
      });
      return;
    }
    if (!sesion.activa || sesion.sesion_actual !== false) return;
    cerrando = true;
    try {
      const aceptar = await confirmDialog(`¿Cerrar la sesión seleccionada de <strong>${esc(nombreSesion(sesion))}</strong>?`, {
        title: 'Cerrar sesión', confirmLabel: 'Cerrar sesión',
      });
      if (!aceptar) return;
      await Store.revokeSession(sesion.id);
      toast('Sesión cerrada.', 'success');
      if (activa()) cargar();
    } catch (error) {
      toast(esc(error.message || 'No se pudo cerrar la sesión.'), 'error');
    } finally { cerrando = false; }
  });
  function seleccionarRed(clave) {
    claveSeleccionada = clave;
    pagina = 0;
    seleccion = '';
    pintar('rama');
  }

  function mostrarAmpliado(abrir) {
    ampliado = abrir;
    explorador.classList.toggle('mc-expandido', abrir);
    explorador.querySelector('.mc-titulo h2').textContent = abrir ? 'Topología de conexión' : 'Interconexión por IP';
    explorador.querySelector('.mc-titulo p').textContent = abrir
      ? 'Selecciona una cuenta para consultar sus sesiones y seguir sus conexiones entre redes.'
      : 'Sesiones de escritorio por IP pública observada';
    if (abrir) {
      periodoAnterior = dias.value;
      dias.value = 'todo';
      explorador.setAttribute('role', 'dialog');
      explorador.setAttribute('aria-modal', 'true');
      explorador.setAttribute('aria-label', 'Mapa ampliado de conexiones');
    } else {
      dias.value = periodoAnterior;
      for (const atributo of ['role', 'aria-modal', 'aria-label']) explorador.removeAttribute(atributo);
    }
    ampliar.setAttribute('aria-expanded', String(abrir));
    ampliar.hidden = abrir;
    salirAmpliado.hidden = !abrir;
    buscar('vista-redes').hidden = !abrir;
    cambiarPeriodo();
    if (abrir) explorador.scrollTop = 0;
    else requestAnimationFrame(() => dibujarMapa(sesionesRama, seleccion, puntos));
    (abrir ? salirAmpliado : ampliar).focus({ preventScroll: true });
  }

  ampliar.addEventListener('click', () => mostrarAmpliado(true));
  salirAmpliado.addEventListener('click', () => mostrarAmpliado(false));
  explorador.addEventListener('keydown', e => {
    if (!ampliado) return;
    if (e.key === 'Escape') { e.stopPropagation(); mostrarAmpliado(false); }
    if (e.key === 'Tab') {
      const controles = [...explorador.querySelectorAll('button, select, input, summary, a[href], [tabindex="0"]')]
        .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
      const destino = e.shiftKey && e.target === controles[0] ? controles.at(-1)
        : !e.shiftKey && e.target === controles.at(-1) ? controles[0] : null;
      if (destino) { e.preventDefault(); destino.focus(); }
    }
  });
  buscar('redes').addEventListener('click', e => {
    const cuenta = e.target.closest('[data-mc-radial-cuenta]');
    const pagina = e.target.closest('[data-mc-radial-pagina]');
    if (cuenta) {
      seleccionarRadial(cuenta.dataset.mcRadialCuenta);
      return;
    }
    if (pagina) {
      paginasRadiales.set(pagina.dataset.mcRadialPagina, Number(pagina.dataset.pagina));
      pintarArbol();
      return;
    }
    const boton = e.target.closest('[data-mc-salto]');
    if (!boton) return;
    const destino = [...buscar('redes').querySelectorAll('.mc-arbol-cuenta')]
      .find(nodo => nodo.dataset.mcNodo === boton.dataset.mcSalto);
    if (!destino) return;
    destino.closest('.mc-arbol-ip').open = true;
    destino.open = true;
    destino.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    destino.querySelector('summary').focus({ preventScroll: true });
  });
  function seleccionarRadial(clave) {
    seleccionRadial = clave;
    const [red, cuenta] = JSON.parse(clave);
    const sesiones = new Map(adicionales);
    for (const s of datos.sesiones) sesiones.set(String(s.id), s);
    const filas = buscarSesiones([...sesiones.values()], filtro.value, buscar('buscar').value);
    const cuentas = [...new Set(filas.filter(s => claveRed(s) === red).map(s => String(s.usuario_id ?? s.username)))];
    const indice = cuentas.indexOf(cuenta);
    if (indice >= 0) paginasRadiales.set(red, Math.floor(indice / cuentasPorAnillo));
    pintarArbol();
    const destino = [...buscar('redes').querySelectorAll('[data-mc-radial-cuenta]')].find(b => b.dataset.mcRadialCuenta === clave);
    destino?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    destino?.focus({ preventScroll: true });
  }
  buscar('radial-detalle').addEventListener('click', e => {
    const salto = e.target.closest('[data-mc-salto]');
    if (salto) seleccionarRadial(salto.dataset.mcSalto);
  });
  buscar('radial-redes').addEventListener('click', e => {
    const boton = e.target.closest('[data-mc-ir-red]');
    if (!boton) return;
    const destino = [...buscar('redes').querySelectorAll('[data-mc-radial-red]')].find(el => el.dataset.mcRadialRed === boton.dataset.mcIrRed);
    destino?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  const controlesTopologia = buscar('vista-redes').querySelector('.mc-radial-toolbar');
  controlesTopologia.addEventListener('click', e => {
    const modo = e.target.closest('[data-mc-vista]');
    const zoom = e.target.closest('[data-mc-zoom]');
    if (modo) {
      vistaTopologia = modo.dataset.mcVista;
      for (const b of controlesTopologia.querySelectorAll('[data-mc-vista]')) b.setAttribute('aria-pressed', String(b === modo));
      buscar('radial-zoom').hidden = vistaTopologia !== 'radial';
      if (datos) pintarArbol();
    }
    if (zoom) {
      const paso = Number(zoom.dataset.mcZoom);
      zoomRadial = paso ? Math.min(140, Math.max(70, zoomRadial + paso * 10)) : 100;
      buscar('redes').style.setProperty('--mc-zoom', zoomRadial / 100);
      controlesTopologia.querySelector('[data-mc-zoom="0"]').textContent = zoomRadial + '%';
    }
  });
  function cambiarPeriodo() {
    versionHistorial++;
    cargoHistorial = false;
    cargandoHistorial = false;
    cursorHistorial = null;
    adicionales.clear();
    firma = '';
    if (ampliado) {
      buscar('redes').innerHTML = '<p class="mc-vacio">Cargando ramificaciones…</p>';
      buscar('mas-historial').hidden = true;
      buscar('estado-historial').textContent = '';
    }
    cargar();
  }
  buscar('mas-historial').addEventListener('click', async () => {
    if (!ampliado || !cursorHistorial || cargandoHistorial) return;
    const version = versionHistorial;
    const periodo = dias.value;
    const boton = buscar('mas-historial');
    const estadoHistorial = buscar('estado-historial');
    cargandoHistorial = true;
    boton.disabled = true;
    estadoHistorial.textContent = 'Cargando sesiones anteriores…';
    try {
      const respuesta = await Store.getMapaConexiones(periodo, cursorHistorial);
      if (!activa() || version !== versionHistorial) return;
      for (const s of [...datos.sesiones, ...respuesta.sesiones]) adicionales.set(String(s.id), s);
      cargoHistorial = true;
      cursorHistorial = respuesta.siguiente;
      pintarArbol();
      estadoHistorial.textContent = cursorHistorial ? 'Se agregaron más sesiones al mapa.' : 'Se cargó todo el historial disponible.';
    } catch (error) {
      if (activa() && version === versionHistorial) estadoHistorial.textContent = error.message || 'No se pudieron cargar más sesiones.';
    } finally {
      if (version === versionHistorial) { cargandoHistorial = false; boton.disabled = false; }
    }
  });
  red.addEventListener('change', () => seleccionarRed(red.value));
  actualizar.addEventListener('click', () => cargar());
  dias.addEventListener('change', cambiarPeriodo);
  filtro.addEventListener('change', () => pintar('rama'));
  buscar('buscar').addEventListener('input', () => pintar('rama'));
  buscar('exportar').addEventListener('click', () => {
    if (!visibles.length) return;
    const href = URL.createObjectURL(new Blob(['\uFEFF', csvSesiones(visibles, datos.actualizado)], { type: 'text/csv;charset=utf-8' }));
    const enlace = document.createElement('a');
    enlace.href = href;
    enlace.download = 'conexiones-dst.csv';
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  });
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
    if (!document.hidden && !enCurso) cargar(true);
  }, 5000);
}
