// Driver registration with documents: details, then one document at a time, then the end.
// After a failure, the button continues where it stopped: files already received are not sent again.
(() => {
  const API = window.DRIVER_API || 'https://api.tekeche.com/api/driver-applications';
  const MAX_FILE = 8 * 1024 * 1024;
  const DOCS = [
    ['national_id_front', "CNI, passeport ou titre de séjour (recto)", true],
    ['national_id_back', 'CNI (verso)', false],
    ['drivers_license', 'Permis de conduire', true],
    ['vehicle_registration', 'Carte grise', true],
    ['vehicle_insurance', 'Assurance du véhicule', true],
    ['vehicle_roadworthiness', 'Visite technique', true],
    ['criminal_record', 'Casier judiciaire B3 (moins de 3 mois)', true],
    ['vehicle_photo', 'Photo du véhicule, plaque visible', true],
    ['selfie', 'Photo de vous avec votre CNI', false],
  ];
  const $ = (id) => document.getElementById(id);
  const form = $('driver-form');
  let current = null;   // { key, id, token, sent }: the application being sent

  $('doc-list').innerHTML = DOCS.map(([type, label, required]) => `
    <div class="doc-row">
      <label for="doc-${type}">${label}${required ? ' *' : ' (facultatif)'}</label>
      <input type="file" id="doc-${type}" accept="image/jpeg,image/png,image/webp,application/pdf"${required ? ' required' : ''}>
      <span class="doc-state" id="state-${type}" aria-live="polite"></span>
    </div>`).join('');
  $('license-expiry').min = new Date(Date.now() + 864e5).toISOString().slice(0, 10);

  // Phone photos weigh several MB: smaller ones are still readable and leave faster.
  async function shrink(file) {
    if (!file.type.startsWith('image/') || file.size < 700 * 1024) return file;
    try {
      const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, 2000 / Math.max(picture.width, picture.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(picture.width * scale); canvas.height = Math.round(picture.height * scale);
      canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
      const small = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.8));
      return small && small.size < file.size ? small : file;
    } catch { return file; }
  }

  // Messages for the driver. Anything else is shown as "try again".
  class Refused extends Error { constructor(message, status) { super(message); this.status = status; } }
  async function call(path, options) {
    const res = await fetch(API + path, options);
    const reply = await res.json().catch(() => ({}));
    if (!res.ok) throw new Refused([400, 404, 413, 429].includes(res.status) ? reply.message || '' : '', res.status);
    return reply;
  }

  async function send(event) {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]');
    const label = button.dataset.label || (button.dataset.label = button.textContent);
    const error = $('form-error');
    const show = (text) => { error.textContent = `⚠️ ${text}`; error.style.display = 'block'; };
    error.style.display = 'none';

    const details = Object.fromEntries([...new FormData(form)].filter(([, value]) => typeof value === 'string'));
    details.brand = 'tekeche';
    details.consent = $('cgv').checked;
    if (!/^((\+|00)?225)?\d{10}$/.test(details.phone.replace(/[\s.()-]/g, ''))) {
      return show('Entrez un numéro à 10 chiffres, par exemple 07 12 34 56 78.');
    }
    const files = DOCS.map(([type, name]) => ({ type, name, file: $(`doc-${type}`).files[0] })).filter((d) => d.file);
    const heavy = files.find((d) => !d.file.type.startsWith('image/') && d.file.size > MAX_FILE);
    if (heavy) return show(`${heavy.name} : fichier trop lourd (8 Mo maximum).`);

    button.disabled = true;
    let step = '';
    try {
      const key = JSON.stringify(details);
      if (!current || current.key !== key) {
        button.textContent = 'Envoi en cours…';
        const { id, token } = await call('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: key });
        current = { key, id, token, sent: {} };
        document.querySelectorAll('.doc-state').forEach((el) => { el.textContent = ''; });
      }
      const headers = { 'X-Application-Token': current.token };
      for (const [i, { type, name, file }] of files.entries()) {
        const mark = `${file.name}/${file.size}/${file.lastModified}`;
        if (current.sent[type] === mark) continue;
        step = `${name} : `;
        button.textContent = `Document ${i + 1} sur ${files.length}…`;
        $(`state-${type}`).textContent = '…';
        const body = new FormData();
        body.append('docType', type);
        body.append('document', await shrink(file), 'document');
        await call(`/${current.id}/documents`, { method: 'POST', headers, body });
        current.sent[type] = mark;
        $(`state-${type}`).textContent = '✅';
      }
      step = '';
      button.textContent = 'Envoi en cours…';
      await call(`/${current.id}/submit`, { method: 'POST', headers });
      current = null;
      $('form-success').style.display = 'block';
      button.textContent = '✅ Dossier envoyé !';
    } catch (err) {
      const reason = err instanceof Refused ? err.message : '';
      if (err instanceof Refused && err.status === 404) current = null;   // too old: start again next time
      document.querySelectorAll('.doc-state').forEach((el) => { if (el.textContent !== '✅' || !current) el.textContent = ''; });
      show(`Dossier non envoyé. ${step}${reason || 'Vérifiez votre connexion et appuyez de nouveau sur le bouton : les documents déjà reçus sont gardés.'} Vous pouvez aussi écrire à support@livbiko.com.`);
      button.disabled = false;
      button.textContent = label;
    }
  }
  form.addEventListener('submit', send);
})();
