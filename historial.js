'use strict';
// Historial y estadísticas con filtro por año. Lo usan la app local y la web pública (se publica tal cual).
// filas: [{ anio, alias, sorteos, numeros, gastado_cent, ganados, vendidos, recaudado_cent }]
// terminados: [{ id, anio, titulo, fecha_sorteo, precio_cent, ganador_alias, ganador_num, ocupados, con_cantidades, premios }]
window.Historial = (() => {
  // Se recuerda al volver de la ficha de un sorteo.
  const est = { anio: 0, orden: 'ganados', busca: '', filas: 15, sorteos: 24 };
  const dos = (n) => String(n).padStart(2, '0');
  const euros = (c) => (c / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
  const entero = (n) => n.toLocaleString('es-ES', { useGrouping: 'always' });
  const llano = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const COLS = [
    ['ganados', 'Ganados', entero], ['gastado_cent', 'Gastado', euros], ['sorteos', 'Sorteos', entero],
    ['numeros', 'Números', entero], ['vendidos', 'Vendidos', entero],
  ];
  const detallado = (t) => t.ocupados > 0 || t.con_cantidades;

  function sumar(filas, anio) {
    const m = new Map();
    for (const f of filas) {
      if (anio && f.anio !== anio) continue;
      const t = m.get(f.alias) || { alias: f.alias, ganados: 0, gastado_cent: 0, sorteos: 0, numeros: 0, vendidos: 0 };
      for (const [k] of COLS) t[k] += f[k];
      m.set(f.alias, t);
    }
    return [...m.values()];
  }

  function crear({ h, filas, terminados, imagen, yo }) {
    const raiz = h('div', { class: 'historial' });
    const anios = [...new Set(terminados.map((t) => t.anio))].sort((a, b) => b - a);
    if (est.anio && !anios.includes(est.anio)) est.anio = 0;
    const cuerpo = h('div', {});
    const desdeCero = () => { est.filas = 15; est.sorteos = 24; };
    const buscar = h('input', {
      type: 'search', value: est.busca, placeholder: 'Buscar persona o coche', 'aria-label': 'Buscar persona o coche', autocomplete: 'off',
      oninput: (e) => { est.busca = e.target.value; desdeCero(); pintar(); },
    });
    const pildoras = h('div', { class: 'anios', role: 'group', 'aria-label': 'Año' });
    raiz.append(h('div', { class: 'filtros' }, pildoras, buscar), cuerpo);
    const mas = (texto, fn) => h('div', { class: 'botones', style: { justifyContent: 'center' } }, h('button', { type: 'button', onclick: fn }, texto));
    const cifra = (valor, texto) => h('div', { class: 'cifra' }, h('b', {}, valor), h('span', {}, texto));

    function pintar() {
      pildoras.replaceChildren(...[0, ...anios].map((a) => h('button', {
        type: 'button', class: est.anio === a ? 'activo' : null, 'aria-pressed': est.anio === a ? 'true' : 'false',
        onclick: () => { est.anio = a; desdeCero(); pintar(); },
      }, a || 'Todo')));

      const lista = terminados.filter((t) => !est.anio || t.anio === est.anio);
      const gente = sumar(filas, est.anio);
      const sinDetalle = lista.filter((t) => !detallado(t)).length;
      const b = llano(est.busca.trim());
      const col = COLS.find((c) => c[0] === est.orden);
      gente.sort((x, y) => y[est.orden] - x[est.orden] || y.ganados - x.ganados || y.gastado_cent - x.gastado_cent || x.alias.localeCompare(y.alias, 'es'));
      gente.forEach((g, i) => { g.puesto = i + 1; });
      const max = Math.max(1, ...gente.map((g) => g[est.orden]));
      const tabla = gente.filter((g) => !b || llano(g.alias).includes(b));
      const coches = lista.filter((t) => !b || llano([t.titulo, t.ganador_alias, t.vendedor_alias, ...t.premios.map((p) => p.ganador_alias)]
        .filter(Boolean).join(' ')).includes(b));

      cuerpo.replaceChildren(...[
        h('div', { class: 'cifras' },
          cifra(entero(lista.length), lista.length === 1 ? 'sorteo' : 'sorteos'),
          cifra(euros(gente.reduce((t, g) => t + g.gastado_cent, 0)), sinDetalle ? 'jugados (incompleto)' : 'jugados'),
          cifra(entero(gente.filter((g) => g.ganados).length), 'ganadores distintos'),
          cifra(entero(gente.filter((g) => g.numeros).length), 'personas con números')),
        sinDetalle > 0 && h('p', { class: 'nota' },
          `De ${sinDetalle} ${sinDetalle === 1 ? 'sorteo' : 'sorteos'} no hay tablero: cuentan para «Ganados» y «Vendidos», pero no para «Gastado», «Sorteos» ni «Números».`),

        h('h2', {}, `Por persona${est.anio ? ` · ${est.anio}` : ''}`),
        tabla.length ? h('div', { class: 'desliza' }, h('table', { class: 'tabla stats' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Persona'), COLS.map(([k, t]) => h('th', { class: 'num', 'aria-sort': k === est.orden ? 'descending' : 'none' },
            h('button', {
              type: 'button', class: `orden${k === est.orden ? ' activo' : ''}`, title: `Ordenar por ${t.toLowerCase()}`,
              onclick: () => { est.orden = k; pintar(); },
            }, t, k === est.orden ? ' ▾' : ''))))),
          h('tbody', {}, tabla.slice(0, est.filas).map((g) => h('tr', { class: g.alias === yo ? 'yo' : null },
            h('td', {}, h('span', { class: 'puesto' }, g.puesto), g.alias,
              h('span', { class: 'marca-barra', title: `${col[1]}: ${col[2](g[est.orden])}` }, h('i', { style: { width: `${(g[est.orden] / max) * 100}%` } }))),
            COLS.map(([k, , f]) => h('td', { class: `num${k === est.orden ? ' fuerte' : ''}` }, g[k] ? f(g[k]) : '–')))))))
          : h('p', { class: 'vacio' }, 'Nadie con ese nombre.'),
        tabla.length > est.filas && mas(`Ver todas (${tabla.length})`, () => { est.filas = 1e6; pintar(); }),

        h('h2', {}, `Sorteos${est.anio ? ` de ${est.anio}` : ''} (${coches.length})`),
        coches.length ? h('div', { class: 'hist-lista' }, coches.slice(0, est.sorteos).map(ficha)) : h('p', { class: 'vacio' }, 'Ningún sorteo con ese texto.'),
        coches.length > est.sorteos && mas(`Ver más (quedan ${coches.length - est.sorteos})`, () => { est.sorteos += 48; pintar(); }),
      ].filter(Boolean));
    }

    function ficha(t) {
      const dia = new Date(t.fecha_sorteo || `${t.actualizado.replace(' ', 'T')}Z`)
        .toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
      const ganador = t.premios.length > 1
        ? t.premios.map((p) => h('span', { class: 'premio' }, `🏆 ${dos(p.numero)} · ${p.ganador_alias || '¿?'}`))
        : t.ganador_alias ? `🏆 ${dos(t.ganador_num)} · ${t.ganador_alias}` : `Salió el ${dos(t.ganador_num)} · ganador sin datos`;
      return h('a', { class: 'hist-ficha', href: `#/sorteo/${t.id}` },
        h('span', { class: 'foto' }, imagen(t) || '🚗'),
        h('span', { class: 'txt' },
          h('b', {}, t.titulo),
          h('span', { class: 'gana' }, ganador),
          h('small', {}, [dia, t.precio_cent ? `${euros(t.precio_cent)}/nº` : null, detallado(t) ? null : 'sin tablero'].filter(Boolean).join(' · '))));
    }
    pintar();
    return raiz;
  }
  return { crear };
})();
