// Control de accesos QR · TIMT. Versión 0.1.0 (28 dic 2026).
// Va dentro de una hoja de cálculo propia, separada de «Incidencias Generales IF».
const TZ = 'America/Mexico_City';
const HOJAS = {
  Personal: 'id,clave,num,nombre,empresa,area,modalidad,dias,de,a,estaciones,desde,hasta,estado,baja_fecha,actualizado',
  Fotos: 'id,foto',
  Empresas: 'empresa,areas',
  Folios: 'id,clave,folio,area,estacion,pk,descripcion,estado,llegada,creado,creado_por',
  Movimientos: 'id,fecha,tipo,visita,persona,nombre,empresa,folio,motivo,estacion,fuente,lat,lon,precision,usuario,permiso_cco,detalle,hora_celular',
  Dentro: 'persona,nombre,empresa,fecha,estacion,visita,folio,motivo',
  Estaciones: 'estacion,lat,lon,radio',
  Usuarios: 'usuario,nombre,rol,salt,hash,activo,cambiar',
  Cargas: 'fecha,usuario,empresa,modo,archivo,altas,cambios,bajas'
};
const COL = {};
Object.keys(HOJAS).forEach(h => { COL[h] = HOJAS[h].split(','); });
const ESTACIONES = ['Zinacantepec', 'Toluca Centro', 'Metepec', 'Lerma', 'Santa Fe', 'Vasco de Quiroga', 'Observatorio'];
const VIADUCTO = 'Viaducto', RADIO = 300, PRECISION_MAX = 200, ANTES = 60, HORAS_SESION = 12;
const MOTIVOS = ['Otra actividad', 'Traslado a otra estación'];
const DIAS = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const ROLES = ['guardia', 'supervisor', 'mda', 'lider'];

// ---------- Hoja de cálculo ----------
const hoja = n => SpreadsheetApp.getActive().getSheetByName(n);
function leer(n) {
  const s = hoja(n), u = s.getLastRow();
  if (u < 2) return [];
  return s.getRange(2, 1, u - 1, COL[n].length).getDisplayValues().map((v, i) => {
    const o = { _r: i + 2 };
    COL[n].forEach((c, j) => { o[c] = v[j]; });
    return o;
  });
}
// Todo se guarda como texto. Se quita el inicio que Google tomaría como fórmula.
const txt = v => String(v == null ? '' : v).replace(/^[\s=+@]+/, '').slice(0, 45000);
const fila = (n, o) => COL[n].map(c => txt(o[c]));
function agregar(n, os) {
  if (!os.length) return;
  const s = hoja(n), r = s.getLastRow() + 1, falta = r + os.length - 1 - s.getMaxRows();
  if (falta > 0) s.insertRowsAfter(s.getMaxRows(), falta + 200);
  s.getRange(r, 1, os.length, COL[n].length).setNumberFormat('@').setValues(os.map(o => fila(n, o)));
}
function guardar(n, o) { hoja(n).getRange(o._r, 1, 1, COL[n].length).setNumberFormat('@').setValues([fila(n, o)]); }
const ahora = () => Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
const nuevoId = () => Utilities.getUuid().replace(/-/g, '');
const mal = m => { throw new Error(m); };

// ---------- Reglas ----------
const minutos = h => { const m = /^(\d{1,2}):(\d{2})/.exec(h || ''); return m ? m[1] * 60 + Number(m[2]) : NaN; };
const diaNum = f => Math.round(Date.UTC(+f.slice(0, 4), f.slice(5, 7) - 1, +f.slice(8, 10)) / 864e5);
const enVigencia = (p, d) => (!p.desde || d >= diaNum(p.desde)) && (!p.hasta || d <= diaNum(p.hasta));
// Devuelve '' si puede entrar, o el motivo por el que se le niega.
// Con horario: puede llegar tarde, pero no entrar después de la hora final. El turno puede cruzar la medianoche.
function motivoNegado(p, cuando, est) {
  if (p.estado === 'Baja') return 'Dado de baja';
  if (p.estado !== 'Activo') return 'No está activo en el listado';
  const hoy = diaNum(cuando), min = hoy * 1440 + minutos(cuando.slice(11));
  const lugares = lista(p.estaciones);
  if (lugares.length && lugares.indexOf(est) < 0) return 'No tiene autorizada la estación ' + est;
  if (p.modalidad !== 'Horario') return enVigencia(p, hoy) ? '' : 'Fuera de su vigencia';
  const de = minutos(p.de), a = minutos(p.a), dias = lista(p.dias);
  let vigente = enVigencia(p, hoy);
  for (let d = hoy - 1; d <= hoy + 1; d++) {
    if (!enVigencia(p, d) || (dias.length && dias.indexOf(DIAS[(d + 4) % 7]) < 0)) continue;
    const ini = d * 1440 + de - ANTES, fin = d * 1440 + a + (a <= de ? 1440 : 0);
    if (min >= ini && min <= fin) return '';
  }
  return vigente ? 'Fuera de su horario, de ' + p.de + ' a ' + p.a : 'Fuera de su vigencia';
}
const lista = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
function areasDe(empresa) { const e = leer('Empresas').find(x => x.empresa === empresa); return e ? lista(e.areas) : []; }
const abiertos = (folios, areas, est) => folios.filter(f => f.estado === 'Abierto' && f.estacion === est && areas.indexOf(f.area) >= 0);

function metros(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
  return 12742000 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
}
const coord = (v, max) => v !== '' && v != null && isFinite(v) && Math.abs(v) <= max;
// La estación sale del GPS. Si no hay señal o es imprecisa, vale la que elige el guardia y queda marcada.
function porGPS(l) {
  if (!coord(l.lat, 90) || !coord(l.lon, 180) || !(l.acc <= PRECISION_MAX)) return { est: '', cerca: '' };
  const con = leer('Estaciones').filter(e => e.lat && e.lon).map(e => ({ e: e.estacion, r: Number(e.radio) || RADIO, d: metros(+l.lat, +l.lon, +e.lat, +e.lon) })).sort((x, y) => x.d - y.d);
  if (!con.length) return { est: '', cerca: '' };
  if (con[0].d <= con[0].r) return { est: con[0].e, cerca: '' };
  return con.length < ESTACIONES.length ? { est: '', cerca: '' } : { est: VIADUCTO, cerca: con[0].e + ' a ' + Math.round(con[0].d) + ' m' };
}
function lugar(l) {
  l = l || {};
  const g = porGPS(l), validos = ESTACIONES.concat(VIADUCTO), base = { lat: coord(l.lat, 90) ? l.lat : '', lon: coord(l.lon, 180) ? l.lon : '', precision: l.acc ? Math.round(l.acc) : '', cerca: g.cerca };
  if (l.manual) {
    if (validos.indexOf(l.manual) < 0) mal('Elige una estación de la lista');
    if (l.manual !== g.est) return Object.assign(base, { est: l.manual, fuente: g.est ? 'Guardia (GPS: ' + g.est + ')' : 'Guardia' });
  }
  if (!g.est) mal('ESTACION');
  return Object.assign(base, { est: g.est, fuente: 'GPS' });
}
function mover(u, l, tipo, o) {
  return Object.assign({ id: nuevoId(), fecha: ahora(), tipo, estacion: l.est, fuente: l.fuente, lat: l.lat, lon: l.lon, precision: l.precision, usuario: u.usuario, detalle: l.cerca }, o);
}
function conCandado(f) {
  const k = LockService.getScriptLock();
  if (!k.tryLock(20000)) mal('El sistema está ocupado. Intenta de nuevo.');
  try { const r = f(); SpreadsheetApp.flush(); return r; } finally { k.releaseLock(); }
}

// ---------- Caseta ----------
const verPersona = p => ({ id: p.id, nombre: p.nombre, empresa: p.empresa, num: p.num, modalidad: p.modalidad === 'Horario' ? p.de + ' a ' + p.a : 'Tiempo completo' });
const verFolio = f => ({ id: f.id, folio: f.folio, area: f.area, estacion: f.estacion, descripcion: f.descripcion });
function escanear(u, d) {
  const l = lugar(d.loc), m = /^TIMT-([PF])-([0-9a-f]{32})$/.exec(String(d.q || '').trim());
  const niega = (a, b, o) => { conCandado(() => agregar('Movimientos', [mover(u, l, 'Negado', Object.assign({ motivo: b, hora_celular: d.hora }, o))])); return Object.assign({ tipo: 'no', a, b, est: l.est }, o && o.extra); };
  if (!m) return niega('QR no válido', 'No es un QR de este sistema');
  if (m[1] === 'F') {
    const f = leer('Folios').find(x => x.clave === m[2]);
    if (!f) return niega('QR no válido', 'El folio no existe');
    if (f.estado !== 'Abierto') return niega('Folio cerrado', 'Llama a la Mesa de Ayuda', { folio: f.folio });
    if (f.estacion !== l.est) return niega('Acceso negado', 'El folio ' + f.folio + ' es de ' + f.estacion + ', no de ' + l.est, { folio: f.folio });
    return { tipo: 'folio', folio: verFolio(f), est: l.est };
  }
  const p = leer('Personal').find(x => x.clave === m[2]);
  if (!p) return niega('Acceso negado', 'El QR no está en el listado. Debe pedir acceso al CCO');
  const foto = (leer('Fotos').find(x => x.id === p.id) || {}).foto || '', r = { tipo: 'persona', est: l.est, p: verPersona(p), foto };
  const dentro = leer('Dentro').find(x => x.persona === p.id);
  if (dentro) r.dentro = { fecha: dentro.fecha, estacion: dentro.estacion };
  else {
    const n = motivoNegado(p, ahora(), l.est);
    if (n) return niega('Acceso negado', n, { persona: p.id, nombre: p.nombre, empresa: p.empresa, extra: { p: r.p, foto } });
  }
  r.folios = abiertos(leer('Folios'), areasDe(p.empresa), l.est).map(verFolio);
  return r;
}
function rechazar(u, d) {
  const l = lugar(d.loc), p = leer('Personal').find(x => x.id === d.persona) || mal('No existe');
  return conCandado(() => { agregar('Movimientos', [mover(u, l, 'Negado', { persona: p.id, nombre: p.nombre, empresa: p.empresa, motivo: 'No coincide con la foto', hora_celular: d.hora })]); return { a: 'Acceso negado', b: 'Quedó registrado que no coincide con la foto' }; });
}
function registrar(u, d) {
  const l = lugar(d.loc), gente = d.gente || [];
  if (!/^[\w-]{8,64}$/.test(d.idem || '')) mal('Falta el identificador del registro');
  if (!gente.length || gente.length > 30) mal('Escanea a las personas que entran');
  return conCandado(() => {
    // Si el celular reintenta por mala señal, no se duplica la entrada.
    const hechos = leer('Movimientos'), ya = hechos.find(x => x.visita === d.idem);
    if (ya) return { repetido: true, a: 'Entrada registrada', b: ya.estacion + ', ' + ya.fecha.slice(11, 16) };
    const cuando = ahora(), todos = leer('Personal'), dentro = leer('Dentro'), folios = leer('Folios'), movs = [], nuevos = [];
    const f = d.folio ? folios.find(x => x.id === d.folio) : null;
    if (d.folio && (!f || f.estado !== 'Abierto')) mal('El folio ya no está abierto');
    if (f && f.estacion !== l.est) mal('El folio es de ' + f.estacion + ', no de ' + l.est);
    if (!f && d.motivo && MOTIVOS.indexOf(d.motivo) < 0) mal('Motivo no válido');
    const vistos = {};
    gente.forEach(g => {
      const cco = txt(g.cco).slice(0, 120), p = g.id ? todos.find(x => x.id === g.id) : { id: 'CCO-' + nuevoId(), nombre: txt(g.nombre).slice(0, 120), empresa: txt(g.empresa).slice(0, 80) };
      if (!p || !p.nombre) mal('Falta el nombre de la persona');
      if (!g.id && !cco) mal('Escribe quién del CCO dio el permiso');
      if (vistos[p.id]) return;
      vistos[p.id] = 1;
      const den = dentro.find(x => x.persona === p.id), n = den || cco ? '' : motivoNegado(p, cuando, l.est);
      if (n) mal(p.nombre + ': ' + n);
      const areas = areasDe(p.empresa);
      if (f && !cco && areas.indexOf(f.area) < 0) mal(p.empresa + ' no atiende ' + f.area);
      if (den && !f) mal(p.nombre + ' ya está dentro');
      if (!f && !d.motivo && (g.id ? abiertos(folios, areas, l.est) : folios.filter(x => x.estado === 'Abierto' && x.estacion === l.est)).length) mal('Hay averías abiertas aquí. Indica a qué viene ' + p.nombre);
      const m = mover(u, l, den ? 'Atiende folio' : 'Entrada', { visita: d.idem, persona: p.id, nombre: p.nombre, empresa: p.empresa, folio: f ? f.folio : '', motivo: f ? '' : d.motivo || '', permiso_cco: cco, hora_celular: d.hora });
      if (f && d.sinQR) m.detalle = [m.detalle, 'No mostró el QR de la avería'].filter(Boolean).join('. ');
      m.fecha = cuando;
      movs.push(m);
      if (!den) nuevos.push({ persona: p.id, nombre: p.nombre, empresa: p.empresa, fecha: cuando, estacion: l.est, visita: d.idem, folio: m.folio, motivo: m.motivo });
    });
    agregar('Movimientos', movs);
    agregar('Dentro', nuevos);
    if (f && !f.llegada) { f.llegada = cuando; guardar('Folios', f); }
    return { a: 'Entrada registrada', b: l.est + ', ' + cuando.slice(11, 16) + (f ? '. Llegada a ' + f.folio + ': ' + f.llegada.slice(11, 16) : '') };
  });
}
function salir(u, d) {
  const l = lugar(d.loc);
  return conCandado(() => {
    const x = leer('Dentro').find(e => e.persona === d.persona);
    if (!x) return { a: 'Salida registrada', b: 'Ya no estaba dentro' };
    const olvido = !!d.olvido, m = mover(u, l, olvido ? 'Salida sin registrar' : 'Salida', { visita: x.visita, persona: x.persona, nombre: x.nombre, empresa: x.empresa, hora_celular: d.hora });
    m.detalle = [m.detalle, 'Entró en ' + x.estacion + ' el ' + x.fecha.slice(0, 16), d.sinQR ? 'Sin mostrar su QR' : ''].filter(Boolean).join('. ');
    agregar('Movimientos', [m]);
    hoja('Dentro').deleteRow(x._r);
    return { a: olvido ? 'Escanea de nuevo su QR' : 'Salida registrada', b: x.nombre + ', ' + l.est + ', ' + m.fecha.slice(11, 16) };
  });
}
const verDentro = () => leer('Dentro').map(x => { delete x._r; return x; });

// ---------- Personal (listas blancas) ----------
const fechaOk = f => /^\d{4}-\d{2}-\d{2}$/.test(f) && new Date(f + 'T00:00:00Z').toISOString().slice(0, 10) === f;
function revisarFila(x, empresa, areas) {
  const e = [], t = k => txt(x[k]).trim().slice(0, 200), p = { num: t('num').toUpperCase(), nombre: t('nombre').replace(/\s+/g, ' '), empresa, area: t('area'), modalidad: t('modalidad'), dias: '', de: '', a: '', estaciones: '', desde: t('desde'), hasta: t('hasta') };
  if (!p.num) e.push('falta el número de empleado');
  if (!p.nombre) e.push('falta el nombre');
  if (t('empresa') && t('empresa').toUpperCase() !== empresa.toUpperCase()) e.push('la empresa no es ' + empresa);
  if (areas.indexOf(p.area) < 0) e.push('el área debe ser ' + areas.join(' o '));
  if (/^horario$/i.test(p.modalidad)) {
    p.modalidad = 'Horario'; p.de = t('de'); p.a = t('a');
    [p.de, p.a].forEach(h => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) e.push('hora no válida: ' + (h || 'vacía')); });
    if (p.de && p.de === p.a) e.push('la hora inicial y la final son iguales');
    const ds = lista(t('dias').toUpperCase()); ds.forEach(k => { if (DIAS.indexOf(k) < 0) e.push('día no válido: ' + k); }); p.dias = ds.join(',');
  } else if (/^tiempo completo$/i.test(p.modalidad)) p.modalidad = 'Tiempo completo';
  else e.push('la modalidad debe ser Horario o Tiempo completo');
  if (!/^todas$/i.test(t('estaciones'))) {
    const es = lista(t('estaciones')), val = ESTACIONES.concat(VIADUCTO);
    p.estaciones = es.map(k => val.find(v => v.toUpperCase() === k.toUpperCase()) || (e.push('estación no válida: ' + k), k)).join(',');
    if (!es.length) e.push('faltan las estaciones; escribe Todas si aplica');
  }
  ['desde', 'hasta'].forEach(k => { if (!fechaOk(p[k])) e.push('falta la fecha «vigente ' + k + '» o no es válida'); });
  if (p.desde > p.hasta) e.push('la vigencia termina antes de empezar');
  return { p, e };
}
const DATOS = ['nombre', 'area', 'modalidad', 'dias', 'de', 'a', 'estaciones', 'desde', 'hasta'];
function cargarLista(u, d) {
  const empresa = txt(d.empresa), areas = areasDe(empresa), filas = d.filas || [], completo = d.modo === 'completo';
  if (!areas.length) mal('La empresa no está dada de alta');
  if (!filas.length) mal('El archivo no tiene personas');
  if (filas.length > 2000) mal('El archivo tiene más de 2,000 personas');
  const hacer = () => {
    const errores = [], vistos = {}, ok = [];
    filas.forEach(x => {
      const r = revisarFila(x, empresa, areas);
      if (r.p.num && vistos[r.p.num]) r.e.push('número de empleado repetido en el renglón ' + vistos[r.p.num]);
      vistos[r.p.num] = x.renglon;
      if (r.e.length) errores.push({ renglon: x.renglon, nombre: r.p.nombre, e: r.e }); else ok.push(r.p);
    });
    const act = leer('Personal').filter(x => x.empresa === empresa), por = {}, cuando = ahora(), altas = [], cambios = [], reingresos = [], bajas = [];
    act.forEach(x => { por[x.num] = x; });
    ok.forEach(p => {
      const v = por[p.num];
      if (!v) altas.push(Object.assign({ id: nuevoId(), clave: nuevoId(), estado: 'Activo', actualizado: cuando }, p));
      // Un reingreso recibe otro QR: el que tenía antes de la baja no revive.
      else if (v.estado === 'Baja') reingresos.push(Object.assign(v, p, { clave: nuevoId(), estado: 'Activo', baja_fecha: '', actualizado: cuando }));
      else if (DATOS.some(k => v[k] !== p[k])) cambios.push(Object.assign(v, p, { actualizado: cuando }));
    });
    if (completo) act.forEach(x => { if (x.estado === 'Activo' && !vistos[x.num]) bajas.push(Object.assign(x, { estado: 'Baja', baja_fecha: cuando, actualizado: cuando })); });
    const n = a => a.map(x => x.nombre), r = { total: filas.length, errores, altas: n(altas), cambios: n(cambios), reingresos: n(reingresos), bajas: n(bajas) };
    // La confirmación solo vale para el mismo resultado que vio la persona.
    r.firma = [altas, cambios, reingresos, bajas].map(a => a.map(x => x.num).join('|')).join('/');
    if (!d.confirmar) return r;
    if (errores.length) mal('Corrige los errores del archivo antes de confirmar');
    if (d.firma !== r.firma) mal('El listado cambió desde la revisión. Vuelve a revisar el archivo');
    cambios.concat(reingresos, bajas).forEach(x => guardar('Personal', x));
    agregar('Personal', altas);
    agregar('Cargas', [{ fecha: cuando, usuario: u.usuario, empresa, modo: completo ? 'Listado completo' : 'Solo altas y cambios', archivo: d.archivo, altas: altas.length + reingresos.length, cambios: cambios.length, bajas: bajas.length }]);
    r.hecho = true;
    return r;
  };
  return d.confirmar ? conCandado(hacer) : hacer();
}
function verPersonal() {
  const con = {};
  leer('Fotos').forEach(f => { con[f.id] = 1; });
  return leer('Personal').map(p => Object.assign(verPersona(p), { estado: p.estado, area: p.area, dias: p.dias, estaciones: p.estaciones || 'Todas', desde: p.desde, hasta: p.hasta, baja: p.baja_fecha, foto: !!con[p.id] }));
}
function cambiarPersona(u, d) {
  return conCandado(() => {
    const p = leer('Personal').find(x => x.id === d.id) || mal('No existe');
    if (p.estado !== 'Activo') mal('La persona ya está dada de baja');
    if (d.que === 'baja') { p.estado = 'Baja'; p.baja_fecha = ahora(); }
    else if (d.que === 'qr') p.clave = nuevoId();
    else mal('Acción no válida');
    p.actualizado = ahora();
    guardar('Personal', p);
    agregar('Movimientos', [{ id: nuevoId(), fecha: ahora(), tipo: d.que === 'baja' ? 'Baja de personal' : 'QR nuevo', persona: p.id, nombre: p.nombre, empresa: p.empresa, usuario: u.usuario }]);
    return true;
  });
}
function guardarFoto(u, d) {
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(d.foto || '') || d.foto.length > 44000) mal('La foto no es válida o es muy grande');
  return conCandado(() => {
    const p = leer('Personal').find(x => d.id ? x.id === d.id : x.empresa === d.empresa && x.num === String(d.num || '').toUpperCase());
    if (!p) return { falta: true };
    const f = leer('Fotos').find(x => x.id === p.id);
    if (f) guardar('Fotos', Object.assign(f, { foto: d.foto })); else agregar('Fotos', [{ id: p.id, foto: d.foto }]);
    return { nombre: p.nombre };
  });
}
function credenciales(u, d) {
  const ids = d.ids || [], fotos = {};
  leer('Fotos').forEach(f => { fotos[f.id] = f.foto; });
  return leer('Personal').filter(p => p.estado === 'Activo' && ids.indexOf(p.id) >= 0).slice(0, 100).map(p => Object.assign(verPersona(p), { foto: fotos[p.id] || '', q: 'TIMT-P-' + p.clave }));
}

// ---------- Averías, movimientos y ajustes ----------
function verFolios() { return leer('Folios').reverse().slice(0, 200).map(f => Object.assign(verFolio(f), { estado: f.estado, llegada: f.llegada, pk: f.pk, creado: f.creado, q: 'TIMT-F-' + f.clave })); }
function nuevoFolio(u, d) {
  const f = { folio: txt(d.folio).trim().toUpperCase(), area: txt(d.area), estacion: txt(d.estacion), pk: txt(d.pk), descripcion: txt(d.descripcion).slice(0, 500) };
  if (!f.folio || !f.descripcion) mal('Falta el folio o la descripción');
  if (ESTACIONES.concat(VIADUCTO).indexOf(f.estacion) < 0) mal('Elige la estación');
  if (!leer('Empresas').some(e => lista(e.areas).indexOf(f.area) >= 0)) mal('Ninguna empresa atiende esa área');
  return conCandado(() => {
    if (leer('Folios').some(x => x.folio === f.folio)) mal('Ese folio ya existe');
    agregar('Folios', [Object.assign(f, { id: nuevoId(), clave: nuevoId(), estado: 'Abierto', creado: ahora(), creado_por: u.usuario })]);
    return true;
  });
}
function estadoFolio(u, d) {
  return conCandado(() => { const f = leer('Folios').find(x => x.id === d.id) || mal('No existe'); f.estado = d.abrir ? 'Abierto' : 'Cerrado'; guardar('Folios', f); return true; });
}
function movimientos(u, d) {
  const de = fechaOk(d.de || '') ? d.de : ahora().slice(0, 10), a = fechaOk(d.a || '') ? d.a : de;
  return leer('Movimientos').filter(m => m.fecha.slice(0, 10) >= de && m.fecha.slice(0, 10) <= a).reverse().slice(0, 5000).map(m => { delete m._r; return m; });
}
const verEstaciones = () => leer('Estaciones').map(e => ({ estacion: e.estacion, lat: e.lat, lon: e.lon, radio: e.radio }));
function guardarEstacion(u, d) {
  if (!coord(d.lat, 90) || !coord(d.lon, 180)) mal('No hay ubicación');
  if (!(d.acc <= 50)) mal('La precisión del GPS es de ' + Math.round(d.acc) + ' m. Sal a un lugar abierto e intenta de nuevo');
  return conCandado(() => { const e = leer('Estaciones').find(x => x.estacion === d.estacion) || mal('No existe'); e.lat = d.lat; e.lon = d.lon; guardar('Estaciones', e); return true; });
}
const verUsuarios = () => leer('Usuarios').map(x => ({ usuario: x.usuario, nombre: x.nombre, rol: x.rol, activo: x.activo }));
function guardarUsuario(u, d) {
  const n = { usuario: txt(d.usuario).trim().toLowerCase(), nombre: txt(d.nombre).trim(), rol: d.rol };
  if (!/^[a-z0-9._-]{3,30}$/.test(n.usuario)) mal('El usuario lleva de 3 a 30 letras o números, sin espacios');
  if (!n.nombre || ROLES.indexOf(n.rol) < 0) mal('Falta el nombre o el rol');
  return conCandado(() => {
    const v = leer('Usuarios').find(x => x.usuario === n.usuario), pin = pinNuevo();
    if (v && !d.reponer) mal('Ese usuario ya existe');
    const x = Object.assign(v || {}, n, { activo: 'Sí', cambiar: 'Sí' }, sal(pin));
    if (v) { guardar('Usuarios', x); cerrarSesiones(n.usuario); } else agregar('Usuarios', [x]);
    return { usuario: n.usuario, pin };
  });
}
function apagarUsuario(u, d) {
  if (d.usuario === u.usuario) mal('No puedes desactivar tu propio usuario');
  return conCandado(() => { const x = leer('Usuarios').find(e => e.usuario === d.usuario) || mal('No existe'); x.activo = 'No'; guardar('Usuarios', x); cerrarSesiones(x.usuario); return true; });
}

// ---------- Sesiones ----------
const huella = s => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
const props = () => PropertiesService.getScriptProperties();
const conPin = (pin, salt) => huella(salt + ':' + pin + ':' + props().getProperty('PIMIENTA'));
const sal = pin => { const salt = nuevoId(); return { salt, hash: conPin(pin, salt) }; };
const pinNuevo = () => String(parseInt(nuevoId().slice(0, 12), 16) % 1000000).padStart(6, '0');
function cerrarSesiones(usuario) { const t = props().getProperties(); Object.keys(t).forEach(k => { if (k.indexOf('S:') === 0 && JSON.parse(t[k]).u === usuario) props().deleteProperty(k); }); }
function entrar(d) {
  const n = String(d.usuario || '').trim().toLowerCase().slice(0, 30), c = CacheService.getScriptCache(), k = 'X:' + n, malos = Number(c.get(k) || 0);
  if (malos >= 5) mal('Demasiados intentos. Espera 1 minuto');
  const x = leer('Usuarios').find(e => e.usuario === n && e.activo === 'Sí');
  if (!x || x.hash !== conPin(String(d.pin || ''), x.salt)) { c.put(k, String(malos + 1), 60); mal('Usuario o PIN incorrecto'); }
  c.remove(k);
  const t = nuevoId() + nuevoId(), hoy = Date.now(), p = props(), todas = p.getProperties();
  Object.keys(todas).forEach(s => { if (s.indexOf('S:') === 0 && JSON.parse(todas[s]).v < hoy) p.deleteProperty(s); });
  p.setProperty('S:' + huella(t), JSON.stringify({ u: n, v: hoy + HORAS_SESION * 36e5 }));
  return { t, usuario: n, nombre: x.nombre, rol: x.rol, cambiar: x.cambiar === 'Sí' };
}
function quien(t) {
  const s = t && props().getProperty('S:' + huella(String(t)));
  if (!s || JSON.parse(s).v < Date.now()) mal('SESION');
  return leer('Usuarios').find(x => x.usuario === JSON.parse(s).u && x.activo === 'Sí') || mal('SESION');
}
function cambiarPin(u, d) {
  if (!/^\d{6}$/.test(d.pin || '') || /^(\d)\1+$/.test(d.pin) || '0123456789 9876543210'.indexOf(d.pin) >= 0) mal('Usa 6 dígitos que no sean iguales ni seguidos');
  return conCandado(() => { Object.assign(u, sal(d.pin), { cambiar: '' }); guardar('Usuarios', u); return true; });
}

// ---------- Entrada única ----------
const TODOS = ROLES, MDA = ['mda', 'lider'], LIDER = ['lider'];
const API = {
  cambiarPin: [TODOS, cambiarPin], escanear: [TODOS, escanear], rechazar: [TODOS, rechazar], registrar: [TODOS, registrar], salir: [TODOS, salir], dentro: [TODOS, verDentro],
  inicio: [TODOS, () => ({ estaciones: verEstaciones(), empresas: leer('Empresas').map(e => ({ empresa: e.empresa, areas: lista(e.areas) })) })],
  cargarLista: [MDA, cargarLista], personal: [MDA, verPersonal], cambiarPersona: [MDA, cambiarPersona], guardarFoto: [MDA, guardarFoto], credenciales: [MDA, credenciales],
  folios: [MDA, verFolios], nuevoFolio: [MDA, nuevoFolio], estadoFolio: [MDA, estadoFolio], movimientos: [MDA, movimientos],
  guardarEstacion: [LIDER, guardarEstacion], usuarios: [LIDER, verUsuarios], guardarUsuario: [LIDER, guardarUsuario], apagarUsuario: [LIDER, apagarUsuario]
};
function atender(p) {
  if (p.f === 'entrar') return entrar(p.d || {});
  const a = Object.prototype.hasOwnProperty.call(API, p.f) ? API[p.f] : mal('Función no válida'), u = quien(p.t);
  if (a[0].indexOf(u.rol) < 0) mal('Tu usuario no tiene permiso');
  if (u.cambiar === 'Sí' && p.f !== 'cambiarPin') mal('CAMBIAR');
  return a[1](u, p.d || {});
}
function doPost(e) {
  let r;
  try { r = { ok: true, r: atender(JSON.parse(e.postData.contents)) }; } catch (x) { r = { ok: false, e: String(x.message || x) }; }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() { return ContentService.createTextOutput('Control de accesos QR'); }

// ---------- Instalación: se ejecuta una vez desde el editor ----------
function instalar() {
  const a = SpreadsheetApp.getActive();
  Object.keys(HOJAS).forEach(n => {
    if (a.getSheetByName(n)) return;
    const s = a.insertSheet(n);
    s.getRange(1, 1, s.getMaxRows(), COL[n].length).setNumberFormat('@');
    s.getRange(1, 1, 1, COL[n].length).setValues([COL[n]]);
    s.setFrozenRows(1);
  });
  if (!props().getProperty('PIMIENTA')) props().setProperty('PIMIENTA', nuevoId());
  if (!leer('Estaciones').length) agregar('Estaciones', ESTACIONES.map(estacion => ({ estacion, radio: RADIO })));
  if (!leer('Empresas').length) agregar('Empresas', [{ empresa: 'HITACHI', areas: 'Boletaje' }]);
  const us = leer('Usuarios'), viejo = us.find(x => x.usuario === 'lider');
  if (!us.length) {
    const pin = pinNuevo();
    agregar('Usuarios', [Object.assign({ usuario: 'admin', nombre: 'Administrador', rol: 'lider', activo: 'Sí', cambiar: 'Sí' }, sal(pin))]);
    Logger.log('Primer acceso. Usuario: admin · PIN: ' + pin + ' (se cambia al entrar)');
  } else if (viejo && !us.some(x => x.usuario === 'admin')) {
    guardar('Usuarios', Object.assign(viejo, { usuario: 'admin', nombre: 'Administrador' }));
    cerrarSesiones('lider');
    Logger.log('El usuario lider ahora se llama admin. Conserva su PIN.');
  }
}
