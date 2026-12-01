class TinaSensors extends HTMLElement {
  connectedCallback() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' }).innerHTML = `
        <style>
          :host{display:block;color:inherit;font:inherit}
          section{display:grid;gap:.75rem;padding:1rem;border:1px solid currentColor;border-radius:.75rem}
          h2,p{margin:0}
          fieldset{display:grid;gap:.5rem;margin:0;min-inline-size:0}
          .actions{display:flex;align-items:center;flex-wrap:wrap;gap:.5rem}
          button,select{font:inherit;min-height:44px;max-width:100%;white-space:normal}
          video{display:block;width:100%;max-height:40vh;background:#171717}
          [hidden]{display:none}
        </style>
        <section aria-labelledby="title">
          <h2 id="title">Sensor preview</h2>
          <p>Capture stays on this page. Nothing is sent or saved.</p>
          <fieldset>
            <legend>Microphone</legend>
            <p id="mic-status" role="status">Off</p>
            <div class="actions"><button id="mic-start" type="button">Start microphone</button><button id="mic-stop" type="button" hidden>Stop microphone</button></div>
          </fieldset>
          <fieldset>
            <legend>Camera</legend>
            <p id="camera-status" role="status">Off</p>
            <label for="camera-facing">Camera choice</label>
            <select id="camera-facing">
              <option value="">Device default</option><option value="user">Front</option><option value="environment">Rear</option>
            </select>
            <div class="actions"><button id="camera-start" type="button">Start camera</button><button id="camera-stop" type="button" hidden>Stop camera</button></div>
            <video id="camera-preview" aria-label="Local camera preview" autoplay muted playsinline hidden></video>
          </fieldset>
        </section>`;
      this.sensors = Object.fromEntries(['mic','camera'].map(kind => [kind, { version: 0, active: false, stream: null }]));
      for (const kind of Object.keys(this.sensors)) {
        this.control(kind + '-start').onclick = () => this.start(kind);
        this.control(kind + '-stop').onclick = () => this.stop(kind);
      }
      this.stopAll = () => {
        for (const kind of Object.keys(this.sensors)) this.stop(kind);
      };
      this.stopWhenHidden = () => { if (document.hidden) this.stopAll(); };
    }
    document.addEventListener('visibilitychange', this.stopWhenHidden);
    window.addEventListener('pagehide', this.stopAll);
    document.addEventListener('tina:sensors-stop', this.stopAll);
  }

  disconnectedCallback() {
    this.stopAll();
    document.removeEventListener('visibilitychange', this.stopWhenHidden);
    window.removeEventListener('pagehide', this.stopAll);
    document.removeEventListener('tina:sensors-stop', this.stopAll);
  }

  control(id) {
    return this.shadowRoot.getElementById(id);
  }

  show(kind, text) {
    const active = this.sensors[kind].active;
    this.control(kind + '-status').textContent = text;
    this.control(kind + '-start').hidden = active;
    this.control(kind + '-stop').hidden = !active;
    if (kind === 'camera') this.control('camera-facing').disabled = active;
  }

  stop(kind, text = 'Off') {
    const sensor = this.sensors[kind];
    sensor.version++;
    sensor.active = false;
    sensor.stream?.getTracks().forEach(track => track.stop());
    sensor.stream = null;
    if (kind === 'camera') {
      const video = this.control('camera-preview');
      video.srcObject = null;
      video.hidden = true;
    }
    this.show(kind, text);
  }

  async start(kind) {
    const sensor = this.sensors[kind];
    if (sensor.active || document.hidden) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.show(kind, 'Capture requires a supported browser and secure page.');
      return;
    }
    const version = ++sensor.version;
    sensor.active = true;
    this.show(kind, 'Waiting for browser permission…');
    const facing = this.control('camera-facing').value;
    try {
      const stream = await navigator.mediaDevices.getUserMedia(kind === 'mic'
        ? { audio: true, video: false }
        : { audio: false, video: facing ? { facingMode: { exact: facing } } : true });
      if (sensor.version !== version || document.hidden || !this.isConnected) {
        stream.getTracks().forEach(track => track.stop());
        if (sensor.version === version) this.stop(kind);
        return;
      }
      sensor.stream = stream;
      const tracks = stream.getTracks();
      for (const track of tracks) track.addEventListener('ended', () => {
        if (sensor.version === version) this.stop(kind, 'Capture ended.');
      }, { once: true });
      if (!tracks.length || tracks.some(track => track.readyState === 'ended')) {
        this.stop(kind, 'Capture ended.');
        return;
      }
      if (kind === 'camera') {
        const video = this.control('camera-preview');
        video.srcObject = stream;
        video.hidden = false;
      }
      this.show(kind, kind === 'mic' ? 'Microphone active locally' : 'Camera preview active locally');
    } catch (error) {
      if (sensor.version !== version) return;
      const message = {
        NotAllowedError: 'Permission denied or dismissed.',
        NotFoundError: 'No matching device found.',
        OverconstrainedError: 'That camera is unavailable. Try Device default.',
        NotReadableError: 'Device unavailable or in use.',
      }[error.name] || 'Capture could not start.';
      this.stop(kind, message);
    }
  }
}

customElements.define('tina-sensors', TinaSensors);

const openSensorPreview = document.getElementById('sensor-open');
const sensorDialog = document.getElementById('sensor-dialog');
openSensorPreview.hidden = false;

openSensorPreview.addEventListener('click', () => {
  if (!document.body.classList.contains('in') || sensorDialog.open) return;
  document.getElementById('bar-more').open = false;
  sensorDialog.showModal();
});

const stopSensorPreview = () => document.dispatchEvent(new Event('tina:sensors-stop'));
sensorDialog.addEventListener('close', stopSensorPreview);
sensorDialog.addEventListener('cancel', stopSensorPreview);
sensorDialog.querySelector('form').addEventListener('submit', stopSensorPreview);
document.getElementById('tina-emergency-off').addEventListener('click', stopSensorPreview);
document.getElementById('out').addEventListener('click', stopSensorPreview);
