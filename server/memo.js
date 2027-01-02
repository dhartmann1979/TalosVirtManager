// Merkt ein Ergebnis kurz. Läuft das Laden schon, warten alle auf denselben Durchgang statt einen zweiten zu starten.
export function memo(load, ttl) {
  let value, at = 0, pending = null, round = 0;
  const get = () => {
    if (at && Date.now() - at < ttl) return Promise.resolve(value);
    if (pending) return pending;
    const mine = round;
    // Die Frist zählt ab dem Ergebnis: Auch langsames Laden staut sich so nicht auf.
    const p = load().then(v => { if (mine === round) { value = v; at = Date.now(); } return v; }).finally(() => { if (pending === p) pending = null; });
    return (pending = p);
  };
  // Nach einer Änderung: Auch ein gerade laufender Durchgang gilt dann als veraltet.
  get.forget = () => { round++; at = 0; pending = null; };
  return get;
}
