import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import {
  Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expressions } from '../chat/emotion';

function send(message) {
  window.ReactNativeWebView.postMessage(JSON.stringify(message));
}

function readModel() {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('GET', './avatar.vrm');
    request.responseType = 'arraybuffer';
    request.onload = () => {
      if (request.response?.byteLength && (request.status === 0 || request.status === 200)) {
        resolve(request.response);
      } else {
        reject(new Error('VRM ファイルを読み込めませんでした。'));
      }
    };
    request.onerror = () => reject(new Error('VRM ファイルを開けませんでした。'));
    request.send();
  });
}

async function start() {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  document.body.appendChild(renderer.domElement);
  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    send({ type: 'error', message: '描画が中断されました。再読み込みしてください。' });
  });

  const scene = new Scene();
  scene.background = new Color('#e8eff7');
  scene.add(new HemisphereLight(0xffffff, 0xc7d6ed, 2));
  const keyLight = new DirectionalLight(0xffffff, 2);
  keyLight.position.set(1, 2, 3);
  scene.add(keyLight);

  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const { userData: { vrm } } = await loader.parseAsync(await readModel(), '');
  if (!vrm) throw new Error('選択したファイルに VRM データがありません。');
  VRMUtils.rotateVRM0(vrm);
  scene.add(vrm.scene);
  scene.updateMatrixWorld(true);
  vrm.humanoid.getNormalizedBoneNode('leftUpperArm').rotation.z = 1.15;
  vrm.humanoid.getNormalizedBoneNode('rightUpperArm').rotation.z = -1.15;

  const hip = vrm.humanoid.getRawBoneNode('hips').getWorldPosition(new Vector3());
  const head = vrm.humanoid.getRawBoneNode('head').getWorldPosition(new Vector3());
  const torso = Math.max(head.y - hip.y, 0.2);
  const focus = head.clone();
  focus.y -= torso * 0.07;
  const camera = new PerspectiveCamera(31, 1, 0.01, 100);

  function resize() {
    const width = window.innerWidth;
    const height = Math.max(window.innerHeight, 1);
    camera.aspect = width / height;
    const distance = torso * 2.65 * Math.max(1, 0.52 / camera.aspect);
    camera.position.copy(focus).add(new Vector3(0, 0, distance));
    camera.lookAt(focus);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  }
  resize();
  window.addEventListener('resize', resize);

  const manager = vrm.expressionManager;
  const supported = expressions.filter((name) => name !== 'neutral' && manager?.getExpression(name));
  window.setVrmExpression = (name) => {
    if (name === 'neutral' || supported.includes(name)) {
      for (const expression of supported) {
        manager.setValue(expression, expression === name ? 1 : 0);
      }
    }
  };

  let speechStartedAt;
  window.setVrmSpeechActive = (active) => {
    speechStartedAt = active ? (speechStartedAt ?? performance.now()) : undefined;
    if (!active) manager?.setValue('aa', 0);
  };

  let previous = performance.now();
  let nextBlink = previous + 1600;
  renderer.setAnimationLoop((now) => {
    const blinkPhase = (now - nextBlink) / 170;
    const blink = blinkPhase >= 0 && blinkPhase < 1 ? Math.sin(blinkPhase * Math.PI) : 0;
    manager?.setValue('blink', blink);
    if (speechStartedAt !== undefined) {
      const elapsed = Math.max(0, now - speechStartedAt) / 1000;
      const opening = Math.abs(Math.sin(elapsed * Math.PI * 4.4));
      manager?.setValue('aa', 0.65 * opening);
    }
    if (blinkPhase >= 1) nextBlink = now + 2200 + Math.random() * 1400;
    vrm.update(Math.min((now - previous) / 1000, 0.05));
    previous = now;
    renderer.render(scene, camera);
  });
  send({ type: 'ready', expressions: supported });
}

start().catch((error) => {
  send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
});
