'use strict';
// Web de solo lectura. Los datos llegan cifrados (PBKDF2-SHA256 + AES-256-GCM): sin la contraseña no hay nada que ver.
// Aquí nunca se guarda la contraseña, solo la clave derivada y solo si se marca "Recordar".
(() => {
  const $app = document.getElementById('app');
  const $menu = document.getElementById('menu');
  const $cab = document.getElementById('cabecera');
  const $aviso = document.getElementById('aviso');
  const GUARDADA = 'sorteos.web.clave';
  const SOY = 'sorteos.web.soy';

  let sobre = null;   // datos.enc.json tal cual
  let clave = null;   // CryptoKey
  let datos = null;   // ya descifrados
  const fotos = new Map(); // archivo -> Promise<url blob>

  const ESTADOS = { abierto: 'Abierto', completo: 'Completo', sorteado: 'Sorteado', enviado: 'Enviado', entregado: 'Entregado' };

  // ---------- utilidades ----------
  function h(tag, attrs, ...hijos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of hijos.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : String(c));
    }
    return el;
  }
  const dos = (n) => String(n).padStart(2, '0');
  const euros = (c) => (c / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
  const fecha = (v) => new Date(v).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const guardar = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
  const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const aB64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
  const pintar = (...nodos) => $app.replaceChildren(...nodos.flat(Infinity).filter((n) => n != null && n !== false));
  let tAviso;
  function aviso(texto, mal) {
    $aviso.textContent = texto;
    $aviso.className = 'ver' + (mal ? ' mal' : '');
    clearTimeout(tAviso);
    tAviso = setTimeout(() => { $aviso.className = ''; }, 3500);
  }

  // ---------- cifrado ----------
  async function pedirSobre() {
    const r = await fetch(`datos.enc.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('No se pueden cargar los datos');
    return r.json();
  }
  async function derivar(contrasena, s) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(contrasena.trim()), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: deB64(s.sal), iterations: s.iter }, base,
      { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
  }
  const abrir = (k, iv, ct) => crypto.subtle.decrypt({ name: 'AES-GCM', iv }, k, ct);
  async function descifrar(k, s) {
    const d = JSON.parse(new TextDecoder().decode(await abrir(k, deB64(s.iv), deB64(s.ct))));
    for (const x of d.sorteos) {
      x.sinTablero = !x.tablero && !!x.num_once; // históricos de los que no se conserva el tablero
      x.tablero = (x.tablero || Array(100).fill(-1)).map((i) => (i < 0 ? null : d.nombres[i]));
    }
    return d;
  }
  function foto(f) {
    if (!fotos.has(f.archivo)) {
      fotos.set(f.archivo, (async () => {
        const r = await fetch(f.archivo);
        if (!r.ok) throw new Error('foto');
        const b = new Uint8Array(await r.arrayBuffer());
        return URL.createObjectURL(new Blob([await abrir(clave, b.slice(0, 12), b.slice(12))], { type: f.mime }));
      })());
    }
    return fotos.get(f.archivo);
  }
  // Las fotos se bajan y descifran solo al acercarse a la pantalla: hay cientos en el historial.
  const mirador = 'IntersectionObserver' in window ? new IntersectionObserver((vistas) => {
    for (const v of vistas) if (v.isIntersecting) { mirador.unobserve(v.target); v.target.cargar(); }
  }, { rootMargin: '400px' }) : null;
  function imagen(f, attrs = {}) {
    const img = h('img', { alt: '', ...attrs });
    img.cargar = () => foto(f).then((u) => { img.src = u; }, () => img.remove());
    if (mirador) mirador.observe(img); else img.cargar();
    return img;
  }
  function verFoto(f) {
    const v = h('div', { class: 'visor', onclick: () => v.remove() }, imagen(f));
    document.body.append(v);
  }

  // ---------- acceso ----------
  function vistaAcceso() {
    $cab.hidden = true;
    const campo = h('input', { id: 'clave', type: 'password', autocomplete: 'current-password', required: true });
    const recordar = h('input', { id: 'recordar', type: 'checkbox', checked: true });
    const boton = h('button', { type: 'submit', class: 'primario', style: { flex: '1' } }, 'Entrar');
    pintar(h('div', { class: 'acceso' },
      h('div', { class: 'logo', 'aria-hidden': 'true' }, '🎲'),
      h('h1', { style: { textAlign: 'center' } }, 'Sorteos 1:18'),
      h('form', {
        class: 'panel',
        onsubmit: async (e) => {
          e.preventDefault();
          boton.disabled = true;
          boton.textContent = 'Abriendo…';
          try {
            const k = await derivar(campo.value, sobre);
            datos = await descifrar(k, sobre);
            clave = k;
            $aviso.className = '';
            guardar(GUARDADA, recordar.checked ? JSON.stringify({ sal: sobre.sal, iter: sobre.iter, k: aB64(await crypto.subtle.exportKey('raw', k)) }) : null);
            navegar();
          } catch {
            aviso('Contraseña incorrecta', true);
            boton.disabled = false;
            boton.textContent = 'Entrar';
            campo.select();
          }
        },
      },
      h('label', { for: 'clave' }, 'Contraseña del grupo'), campo,
      h('label', { class: 'check', for: 'recordar' }, recordar, 'Recordar en este dispositivo'),
      h('div', { class: 'botones' }, boton))));
    campo.focus();
  }
  function salir() {
    guardar(GUARDADA, null);
    clave = null; datos = null;
    for (const p of fotos.values()) p.then((u) => URL.revokeObjectURL(u), () => {});
    fotos.clear();
    vistaAcceso();
  }

  // ---------- vistas ----------
  const chip = (e) => h('span', { class: `chip ${e}` }, ESTADOS[e] || e);
  const hecho = (s) => ['sorteado', 'enviado', 'entregado'].includes(s.estado);
  const ocupados = (s) => s.tablero.filter(Boolean).length;
  const portada = (s) => s.fotos.find((f) => f.tipo === 'anuncio');
  function barra(pct) {
    return h('div', { class: 'barra' + (pct >= 100 ? ' lleno' : '') }, h('i', { style: { width: `${pct}%` } }));
  }

  function tarjeta(s) {
    const n = ocupados(s);
    return h('a', { class: 'tarjeta', href: `#/sorteo/${s.id}` },
      h('div', { class: 'portada' }, portada(s) ? imagen(portada(s)) : '🚗'),
      h('div', { class: 'cuerpo' },
        h('div', { class: 'titulo' }, s.titulo),
        h('div', { class: 'meta' }, chip(s.estado), h('span', {}, s.escala), s.precio_cent > 0 && h('span', {}, `${euros(s.precio_cent)}/nº`)),
        !s.sinTablero && barra(n),
        h('div', { class: 'meta' },
          hecho(s) ? h('span', {}, s.ganador ? `🏆 ${dos(s.ganador_num)} · ${s.ganador}` : 'Ganador sin datos') : h('span', {}, `${n} % · ${100 - n} libres`),
          !hecho(s) && s.fecha_sorteo && h('span', {}, `🎲 ${fecha(s.fecha_sorteo)}`))));
  }

  function vistaInicio() {
    const activos = datos.sorteos.filter((s) => !hecho(s));
    const hechos = datos.sorteos.filter(hecho);
    pintar(
      h('h1', {}, 'Sorteos'),
      activos.length ? h('div', { class: 'tarjetas' }, activos.map(tarjeta)) : h('p', { class: 'vacio' }, 'No hay sorteos en marcha.'),
      hechos.length > 0 && [h('h2', {}, 'Últimos terminados'), h('div', { class: 'tarjetas' }, hechos.slice(0, 6).map(tarjeta)),
        hechos.length > 6 && h('div', { class: 'botones' }, h('a', { class: 'boton', href: '#/historial' }, `Ver los ${hechos.length} y las estadísticas`))],
      pie());
  }

  function vistaSorteo(id) {
    const s = datos.sorteos.find((x) => x.id === Number(id));
    if (!s) { location.hash = '#/'; return; }
    const soy = leer(SOY);
    const n = ocupados(s);
    const premiados = new Set(s.ganador ? [s.ganador_num, ...s.premios.map((p) => p.numero)] : []);
    const porPersona = new Map();
    s.tablero.forEach((a, i) => { if (a) porPersona.set(a, [...(porPersona.get(a) || []), i]); });
    const gente = [...porPersona].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'es'));
    const anuncio = s.fotos.filter((f) => f.tipo === 'anuncio');
    const entrega = s.fotos.filter((f) => f.tipo === 'entrega');
    const galeria = (lista) => lista.length > 0 && h('div', { class: 'galeria' }, lista.map((f) => h('figure', {}, imagen(f, { onclick: () => verFoto(f) }))));
    const pasos = [['abierto', 'Abierto'], ['completo', 'Completo'], ['sorteado', 'Sorteado'], ['enviado', 'Enviado'], ['entregado', 'Entregado']];
    const iPaso = pasos.findIndex(([e]) => e === s.estado);
    const enlace = /^https:\/\/www\.juegosonce\.es\//.test(s.enlace_once || '') ? s.enlace_once : null;

    pintar(
      h('a', { class: 'volver', href: '#/' }, '← Sorteos'),
      h('div', { class: 'cabecera-sorteo' }, chip(s.estado), h('span', { class: 'chip' }, s.escala)),
      h('h1', {}, s.titulo),
      h('div', { class: 'pasos' }, pasos.map(([, t], i) => h('span', { class: i < iPaso ? 'hecho' : i === iPaso ? 'actual' : null }, t))),
      galeria(anuncio),
      h('div', { class: 'datos' },
        h('div', {}, h('b', {}, 'Precio por número'), s.precio_cent ? euros(s.precio_cent) : 'Sin datos'),
        h('div', {}, h('b', {}, 'Vendedor'), s.vendedor),
        s.fecha_sorteo && h('div', {}, h('b', {}, 'Sorteo (ONCE)'), fecha(s.fecha_sorteo))),
      s.descripcion && h('p', { class: 'descripcion' }, s.descripcion),
      hecho(s) && h('section', { class: 'panel oro ganador-banner' },
        h('p', { class: 'suave' }, soy && (soy === s.ganador || s.premios.some((p) => p.ganador_alias === soy)) ? '¡Has ganado!' : 'Ganador'),
        h('div', { class: 'grande' }, dos(s.ganador_num)),
        h('h2', { style: { margin: '.3rem 0' } }, s.ganador ? `🏆 ${s.ganador}` : 'Ganador sin datos'),
        h('p', { class: 'suave' }, `ONCE ${s.num_once}`, enlace && [' · ', h('a', { href: enlace, target: '_blank', rel: 'noopener noreferrer' }, 'resultado oficial')]),
        s.premios.length > 1 && h('ul', { class: 'premios-lista' }, s.premios.map((p) => h('li', {},
          h('span', { class: 'num' }, dos(p.numero)), h('span', {}, h('b', {}, p.ganador_alias || '¿?'), h('br', {}), h('small', {}, `${p.titulo} · ONCE ${p.num_once}`)))))),
      s.estado === 'completo' && h('p', { class: 'panel oro' },
        `🎲 Se sortea ${s.fecha_sorteo ? `el ${fecha(s.fecha_sorteo)} ` : ''}con la ONCE: gana el número de las dos últimas cifras. El ganador saldrá aquí solo.`),
      !s.sinTablero && [
        h('div', { class: 'progreso' },
          h('div', {}, h('span', { class: 'pct' }, `${n} %`), ' ', h('span', { class: 'suave' }, n < 100 ? `${100 - n} libres` : 'completo')),
          h('span', { class: 'suave' }, `${gente.length} participantes`)),
        barra(n),
        h('div', { class: premiados.size ? 'tablero con-ganador' : 'tablero' }, s.tablero.map((a, i) => h('div', {
          class: `celda bloq${a ? (a === soy ? ' mio' : ' otro') : ''}${premiados.has(i) ? ' ganador' : ''}`,
        }, h('span', { class: 'n' }, dos(i)), h('span', { class: 'q' }, a || '')))),
        h('div', { class: 'leyenda' },
          n < 100 && h('span', {}, h('i', { style: { background: 'var(--panel2)' } }), 'Libre'),
          soy && h('span', {}, h('i', { style: { background: 'var(--acento)' } }), 'Tuyo'),
          h('span', {}, h('i', { style: { background: 'var(--ajeno)' } }), soy ? 'De otra persona' : 'Cogido'),
          s.ganador && h('span', {}, h('i', { style: { background: 'var(--oro)' } }), '🏆 Ganador')),
      ],
      !s.sinTablero && h('label', { for: 'soy' }, '¿Quién eres? Tus números salen en verde (solo en este dispositivo)'),
      !s.sinTablero && h('select', { id: 'soy', onchange: (e) => { guardar(SOY, e.target.value || null); vistaSorteo(id); } },
        h('option', { value: '' }, 'Sin elegir'),
        [...new Set([...porPersona.keys(), ...(soy ? [soy] : [])])].sort((a, b) => a.localeCompare(b, 'es'))
          .map((a) => h('option', { value: a, selected: a === soy }, a))),
      entrega.length > 0 && [h('h2', {}, 'Fotos de la entrega'), galeria(entrega)],
      s.cantidades.length > 0 && [h('h2', {}, `Participantes (${s.cantidades.length})`),
        h('p', { class: 'suave' }, 'De este sorteo se sabe cuántos números llevaba cada uno, pero no cuáles.'),
        h('table', { class: 'tabla' }, h('tbody', {}, s.cantidades.map((c) => h('tr', {}, h('td', {}, c.alias), h('td', { class: 'num' }, c.cantidad)))))],
      !s.sinTablero && h('h2', {}, `Participantes (${gente.length})`),
      !s.sinTablero && h('table', { class: 'tabla' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Participante'), h('th', { class: 'num' }, 'Nº'))),
        h('tbody', {}, gente.map(([a, ns]) => h('tr', { class: a === soy ? 'yo' : null },
          h('td', {}, a === s.ganador ? `🏆 ${a}` : a, h('div', { class: 'nums' }, ns.map(dos).join(' '))), h('td', { class: 'num' }, ns.length))))),
      pie());
  }

  function vistaHistorial() {
    const terminados = datos.sorteos.filter(hecho).map((s) => ({
      ...s, anio: Number((s.fecha_sorteo || s.actualizado).slice(0, 4)), ganador_alias: s.ganador, vendedor_alias: s.vendedor,
      ocupados: ocupados(s), con_cantidades: s.cantidades.length > 0,
    }));
    pintar(h('h1', {}, 'Historial'), window.Historial.crear({
      h, filas: datos.filas, terminados, yo: leer(SOY), imagen: (t) => (portada(t) ? imagen(portada(t)) : null),
    }), pie());
  }

  const pie = () => h('p', { class: 'suave', style: { marginTop: '2rem', fontSize: '.8rem' } },
    `Actualizado ${fecha(datos.publicado)} · solo consulta · `, h('button', { type: 'button', class: 'enlace', onclick: salir }, 'Salir'));

  // ---------- rutas y refresco ----------
  function navegar() {
    if (!datos) return vistaAcceso();
    const hash = location.hash || '#/';
    const m = /^#\/sorteo\/(\d+)$/.exec(hash);
    const seccion = hash === '#/historial' ? 'historial' : 'inicio';
    $cab.hidden = false;
    $menu.replaceChildren(...[['inicio', '#/', 'Sorteos'], ['historial', '#/historial', 'Historial']]
      .map(([id, href, t]) => h('a', { href, class: id === seccion ? 'activo' : null }, t)));
    if (m) vistaSorteo(m[1]);
    else if (seccion === 'historial') vistaHistorial();
    else vistaInicio();
  }
  window.addEventListener('hashchange', () => { navegar(); window.scrollTo(0, 0); });

  async function refrescar() {
    if (!datos || document.hidden) return;
    try {
      const s = await pedirSobre();
      if (s.iv === sobre.iv) return;
      const nuevos = await descifrar(clave, s); // si cambió la contraseña, falla y se pide de nuevo
      sobre = s;
      datos = nuevos;
      const y = window.scrollY;
      navegar();
      window.scrollTo(0, y);
      aviso('Actualizado');
    } catch (e) {
      if (e && e.name === 'OperationError') { sobre = await pedirSobre().catch(() => sobre); salir(); }
    }
  }
  setInterval(refrescar, 30000);
  document.addEventListener('visibilitychange', refrescar);

  (async () => {
    try {
      sobre = await pedirSobre();
    } catch (e) {
      return pintar(h('p', { class: 'error' }, e.message));
    }
    try {
      const g = JSON.parse(leer(GUARDADA) || 'null');
      if (g && g.sal === sobre.sal && g.iter === sobre.iter) {
        const k = await crypto.subtle.importKey('raw', deB64(g.k), 'AES-GCM', true, ['decrypt']);
        datos = await descifrar(k, sobre);
        clave = k;
      }
    } catch { guardar(GUARDADA, null); }
    navegar();
  })();
})();
