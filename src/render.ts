import * as THREE from 'three';
import { VRM, VRMLoaderPlugin } from '@pixiv/three-vrm';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

declare global {
  interface Window {
    api: {
      send: (channel: string, data?: any) => void;
      on: (channel: string, callback: (data: any) => void) => void;
      invoke: (channel: string, data?: any) => Promise<any>;
    };
  }
}

export {};

const scene = new THREE.Scene();

// Configuração da câmera
const camera = new THREE.PerspectiveCamera(
  45,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);

camera.position.set(0, 1.9, 3 * 0.5);

// Renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });

renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const canvas = renderer.domElement;

// Luzes
scene.add(new THREE.DirectionalLight(0xffffff, 1));
scene.add(new THREE.AmbientLight(0xffffff, 0.5));

// Loader do VRM
const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));





let vrm: VRM | null = null;
let newEmotionReceived = false;
let mouthIntensity = 0;
let targetMouth = 0;
let talkPose = 0;
let speakingUntil = 0;

window.api.on("avatar:update", (data) => {
  if (!vrm || !vrm.expressionManager) return;

  const emotions = ['relaxed', 'happy', 'surprised', 'angry', 'sad', 'neutral'];

  if (data.expression && emotions.includes(data.expression)) {
    emotions.forEach(e => {
      if (e !== data.expression) vrm.expressionManager.setValue(e, 0);
    });

    currentEmotion = data.expression;
    newEmotionReceived = true;
    emotionValue = 0;
    emotionPhase = 'rising';
    stepIndex = 0;
    nextStepTime = performance.now() / 1000;
  }
});

// --- Drag via Alt ---
let isDragging = false;
let dragMode: 'move' | 'rotate' | null = null;
let previousMousePosition = { x: 0, y: 0 };
let canControl = false;

window.addEventListener('keydown', (e) => {
  if (e.key === 'Alt') {
    canControl = true;
    canvas.style.pointerEvents = 'auto';
  }
});

window.addEventListener('keyup', (e) => {
  if (e.key === 'Alt') {
    canControl = false;
    isDragging = false;
    dragMode = null;
    canvas.style.pointerEvents = 'none';
  }
});

window.addEventListener('mousedown', (e) => {
  if (!canControl || !vrm) return;

  isDragging = true;
  previousMousePosition = { x: e.clientX, y: e.clientY };

  if (e.button === 0) dragMode = 'rotate';
  if (e.button === 2) dragMode = 'move';
});

window.addEventListener('mouseup', () => {
  isDragging = false;
  dragMode = null;
});

window.addEventListener('mousemove', (e) => {
  if (!isDragging || !vrm) return;

  const deltaX = (e.clientX - previousMousePosition.x) / window.innerWidth;
  const deltaY = (e.clientY - previousMousePosition.y) / window.innerHeight;

  if (dragMode === 'move') {
    vrm.scene.position.x += deltaX * 2;
    vrm.scene.position.y -= deltaY * 2;
  }

  if (dragMode === 'rotate') {
    vrm.scene.rotation.y += deltaX * 3;
    vrm.scene.rotation.x += deltaY * 2;
  }

  previousMousePosition = { x: e.clientX, y: e.clientY };
});

// Responsividade
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Carregar VRM
loader.load(
  './assets/Renata2.0.vrm',
  (gltf) => {
    vrm = gltf.userData.vrm as VRM;

    vrm.lookAt.autoUpdate = true;

    if (!vrm) return console.error('VRM não encontrado');

    vrm.scene.scale.set(1.5, 1.5, 1.5);
    vrm.scene.position.set(0, 0, 0);
    vrm.scene.rotation.y = 0;

    scene.add(vrm.scene);

    // if (vrm.humanoid) {
    //   const boneNames = Object.keys(vrm.humanoid.humanBones)
    //     .map(key => vrm.humanoid.humanBones[key]?.node?.name)
    //     .filter(name => name !== undefined);

    //   console.log("Nomes dos Bones:", boneNames);
    //   console.log(vrm.expressionManager?.expressionMap);
    //   console.log(Object.keys(vrm.expressionManager?._expressions || {}));
    // }

    animate();
  },
  undefined,
  (err) => console.error('Erro carregando VRM:', err)
);

const clock = new THREE.Timer();

// --- CONFIGURAÇÕES INICIAIS ---
const initialEmotions = ['neutral'];
const initialMin = 0.0;
const initialMax = 0.1;

let currentInitialEmotion =
  initialEmotions[Math.floor(Math.random() * initialEmotions.length)];

let initialValue = initialMin + Math.random() * (initialMax - initialMin);
let increasing = Math.random() < 0.5;

// Emoções IA
const riseSteps = [
  0.0, 0.05, 0.12, 0.25, 0.40, 0.55, 0.68, 0.78, 0.86, 0.92,
  0.97, 1.0, 0.92, 0.80, 0.68, 0.55, 0.40, 0.25, 0.12, 0.0
];

let currentEmotion = '';
let emotionValue = 0;
let emotionPhase = 'idle';
let stepIndex = 0;

// Piscadas
let nextBlinkTime = 0;
let blinkDuration = 0.20;
let blinkEndTime = 0;

// Controle de tempo
let nextStepTime = 0;

const lookAtTarget = new THREE.Object3D();
lookAtTarget.position.set(0, 1.6, 5);
scene.add(lookAtTarget);



let currentViseme : string | null = null;
let nextSwitchTime = 0;

// --- ANIMAÇÃO PRINCIPAL ---
function animate() {
  requestAnimationFrame(animate);
  clock.update();

  if (!vrm || !vrm.expressionManager) return;

  if (vrm.lookAt) {
    vrm.lookAt.target = lookAtTarget;
  }

  const t = clock.getElapsed();

  const ctx = audioContextOut;
  const now = ctx ? ctx.currentTime : 0;
  const speakTime = Math.max(0, speakingUntil - now);
  const isSpeaking = speakTime > 0;
  const finalTarget = isSpeaking ? targetMouth : 0;

  const speed = finalTarget > mouthIntensity ? 0.3 : 0.15;

  mouthIntensity = THREE.MathUtils.lerp(
    mouthIntensity,
    finalTarget,
    speed
  );

  if (mouthIntensity < 0.01) mouthIntensity = 0;

  // --- EMOÇÃO IA ---
  if (newEmotionReceived && emotionPhase === 'rising') {
    if (t > nextStepTime) {
      emotionValue = riseSteps[stepIndex];
      vrm.expressionManager.setValue(currentEmotion, emotionValue);

      stepIndex++;

      if (stepIndex >= riseSteps.length) {
        emotionValue = riseSteps[riseSteps.length - 1];
        vrm.expressionManager.setValue(currentEmotion, emotionValue);

        emotionPhase = 'idle';
        newEmotionReceived = false;
        currentEmotion = '';
        stepIndex = 0;
      }

      nextStepTime = t + 0.05;
    }

    initialEmotions.forEach(e =>
      vrm.expressionManager.setValue(e, 0)
    );
  }

  // --- EMOÇÃO IDLE ---
  if (!newEmotionReceived) {
    if (increasing) {
      initialValue += 0.01;

      if (initialValue >= initialMax) {
        initialValue = initialMax;
        increasing = false;

        currentInitialEmotion =
          initialEmotions[Math.floor(Math.random() * initialEmotions.length)];
      }
    } else {
      initialValue -= 0.01;

      if (initialValue <= initialMin) {
        initialValue = initialMin;
        increasing = true;

        currentInitialEmotion =
          initialEmotions[Math.floor(Math.random() * initialEmotions.length)];
      }
    }

    initialEmotions.forEach(e => {
      vrm.expressionManager.setValue(
        e,
        e === currentInitialEmotion ? initialValue : 0
      );
    });
  }

  // --- PISCADAS ---
  if (t > nextBlinkTime) {
    vrm.expressionManager.setValue('blinkLeft', 1);
    vrm.expressionManager.setValue('blinkRight', 1);

    blinkEndTime = t + blinkDuration;
    nextBlinkTime = t + 2 + Math.random() * 3;
  }

  if (t > blinkEndTime) {
    vrm.expressionManager.setValue('blinkLeft', 0);
    vrm.expressionManager.setValue('blinkRight', 0);
  }
  
  const FADE = 0.5;

  let speechFactor = THREE.MathUtils.clamp(
    speakTime / FADE,
    0,
    1
  );

  const visemes = ['aa', 'ih', 'ee', 'oh', 'ou'];

  talkPose = THREE.MathUtils.lerp(
  talkPose,
  speechFactor,
  0.08
);

if (isSpeaking) {

  if (t > nextSwitchTime) {
      currentViseme = visemes[Math.floor(Math.random() * visemes.length)];
      targetMouth = 0.4 + Math.random() * 0.6;
      nextSwitchTime = t + 0.1 + Math.random() * 0.1;
    }
} else {
  currentViseme = null;
  targetMouth = 0;
}

visemes.forEach(v => {
  vrm.expressionManager.setValue(
    v,
    v === currentViseme ? mouthIntensity : 0
  );
});
  

  // --- BRAÇOS ---
  const lShoulder = vrm.humanoid.getNormalizedBoneNode('leftShoulder');
  const lUpperArm = vrm.humanoid.getNormalizedBoneNode('leftUpperArm');
  const lLowerArm = vrm.humanoid.getNormalizedBoneNode('leftLowerArm');
  const lHand = vrm.humanoid.getNormalizedBoneNode('leftHand');

  const rShoulder = vrm.humanoid.getNormalizedBoneNode('rightShoulder');
  const rUpperArm = vrm.humanoid.getNormalizedBoneNode('rightUpperArm');
  const rLowerArm = vrm.humanoid.getNormalizedBoneNode('rightLowerArm');
  const rHand = vrm.humanoid.getNormalizedBoneNode('rightHand');

  if (lShoulder && lUpperArm && lLowerArm && lHand &&
      rShoulder && rUpperArm && rLowerArm && rHand) {

    const armTalkStrength = talkPose;
    const armSpeed = 0.6;

    const sway = Math.sin(t * armSpeed) * 0.05;
    const swayAlt = Math.sin(t * armSpeed * 1.3 + 1.0) * 0.05;

    const talkArmOpen = 0.35;

    lShoulder.rotation.z = 0.15 + sway;
    rShoulder.rotation.z = -0.15 - sway;

    lUpperArm.rotation.z = (-1.5 + sway) + (talkArmOpen * armTalkStrength);
    rUpperArm.rotation.z = (1.45 - sway) - (talkArmOpen * armTalkStrength);

    lUpperArm.rotation.x = 0.0 + swayAlt * (1 - armTalkStrength);
    rUpperArm.rotation.x = -0.15 - swayAlt * (1 - armTalkStrength);

    lUpperArm.rotation.y = -1 + sway * 0.5;
    rUpperArm.rotation.y = 1 - sway * 0.5;

    lLowerArm.rotation.x = -0.2 + swayAlt * 0.2;
    rLowerArm.rotation.x = -0.2 - swayAlt * 0.2;

    lLowerArm.rotation.y = 0.05 + sway * 0.3;
    rLowerArm.rotation.y = -0.05 - sway * 0.3;

    const handTalk = Math.sin(t * 3) * 0.03 * armTalkStrength;

    lHand.rotation.x = 0.05 + handTalk;
    rHand.rotation.x = 0.05 - handTalk;

    lHand.rotation.z = -0.02 + swayAlt * 0.2;
    rHand.rotation.z = 0.02 - swayAlt * 0.2;
  }

  // --- BODY ---
  const hips = vrm.humanoid.getNormalizedBoneNode('hips');
  const spine = vrm.humanoid.getNormalizedBoneNode('spine');
  const chest = vrm.humanoid.getNormalizedBoneNode('chest');

  const talkYaw = 0.25 * talkPose;

  if (hips && spine && chest) {
    const bodySpeed = 0.4;

    const idleHip = Math.sin(t * bodySpeed) * 0.2;
    const talkLean = 0.15;

    const hipSway = idleHip * (1 - talkPose);
    const leanForward =
      (Math.sin(t * bodySpeed * 0.7) * 0.01) + (talkPose * talkLean);

    const torsoTwist =
      Math.sin(t * bodySpeed * 0.5) * 0.02 * (1 - talkPose);

    hips.rotation.y = hipSway + talkYaw * 0.3;
    hips.position.x = Math.sin(t * bodySpeed) * 0.01;

    spine.rotation.x = leanForward;
    spine.rotation.z = torsoTwist * 0.5;
    spine.rotation.y = talkYaw * 0.5;

    chest.rotation.y = talkYaw * 0.7;
    chest.rotation.x = leanForward * 1.3;
    chest.rotation.z = torsoTwist * 1.5;
  }

  const neck = vrm.humanoid.getNormalizedBoneNode('neck');
  const head = vrm.humanoid.getNormalizedBoneNode('head');

  if (neck && head) {
    const headFollow = talkYaw * 1.2;

    neck.rotation.y = headFollow * 0.6;
    head.rotation.x = Math.sin(t * 0.5) * 0.02 * talkPose;
  }

  vrm.expressionManager.update();
  vrm.update(clock.getDelta());
  renderer.render(scene, camera);
}

// -----------------------------
// AUDIO / WS
// -----------------------------
let audioWS: WebSocket;
let audioContext: AudioContext | null = null;
let source: MediaStreamAudioSourceNode | null = null;

async function connectAudioServer() {
  console.log("Conectando WebSocket...");

  audioWS = new WebSocket("ws://localhost:8001");

  audioWS.addEventListener("open", () => {
    console.log("Conectado WebSocket!");
  });

  audioWS.onmessage = (event) => {
    const data = JSON.parse(event.data);
    console.log("PARSED:", data);

    if (data.text) {
      window.api.send("ai:prompt", data.text);
    }
  };

  audioWS.onerror = (e) => {
    console.error("WS ERROR", e);
    audioWS.close();
  };

  audioWS.onclose = () => {
    setTimeout(connectAudioServer, 10000);
    console.log("desconectado, tentando reconectar...");
  };
}

async function startRecording() {
  if (audioContext) return;

  console.log("🎤 ativando microfone...");

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false
    }
  });

  audioContext = new AudioContext({ sampleRate: 16000 });
  await audioContext.resume();

  source = audioContext.createMediaStreamSource(stream);

  const workletURL = new URL(
    "./audio-worklet-processor.js",
    window.location.href
  );

  await audioContext.audioWorklet.addModule(workletURL);

  const workletNode = new AudioWorkletNode(
    audioContext,
    "pcm-processor"
  );

  source.connect(workletNode);

  let lastSend = 0;

  workletNode.port.onmessage = (event) => {
    const now = Date.now();
    if (now - lastSend < 20) return;

    lastSend = now;

    if (audioWS.readyState === 1) {
      audioWS.send(event.data);
    }
  };
}

// -----------------------------
// AUDIO PLAYBACK
// -----------------------------
let audioContextOut: AudioContext | null = null;
let nextTime = 0;
let currentSampleRate = 22050;
let streamStarted = false;
let gainNode: GainNode | null = null;

function initAudioOutput() {
  audioContextOut = new AudioContext();

  gainNode = audioContextOut.createGain();
  gainNode.gain.value = 1;

  gainNode.connect(audioContextOut.destination);
}

function setVolume(volume: number) {
  if (!gainNode) return;
  gainNode.gain.value = volume;
}



window.api.on("audio:meta", ({ sampleRate, reset }) => {
  currentSampleRate = sampleRate;

  if (reset) {
    nextTime = 0;
    streamStarted = false;
  }
});

window.api.on("audio:play-float32", ({ buffer }) => {
  const ctx = audioContextOut;
  if (!ctx || !gainNode) return;

  const float32 = new Float32Array(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength / 4
  );

  const audioBuffer = ctx.createBuffer(1, float32.length, currentSampleRate);
  audioBuffer.copyToChannel(float32, 0);

  const source = ctx.createBufferSource();
  source.buffer = audioBuffer;


  source.connect(gainNode);

  const now = ctx.currentTime;
  const SAFETY_OFFSET = 0.02;

  if (!streamStarted) {
    nextTime = now + SAFETY_OFFSET;
    streamStarted = true;
  }

  if (nextTime < now) {
    nextTime = now + SAFETY_OFFSET;
  }

  source.start(nextTime);
  nextTime += audioBuffer.duration;
  // const duration = audioBuffer.duration;
  speakingUntil = nextTime;

});


window.api.on("toggle-volume-control", () => {
  const volumeControl = document.getElementById("volumeControl") as HTMLDivElement;

  const isHidden = volumeControl.style.display === "none";
  volumeControl.style.display = isHidden ? "flex" : "none";
});

// -----------------------------
// INIT
// -----------------------------
window.addEventListener("DOMContentLoaded", async () => {
  console.log("🚀 APP INICIADO");

  
  initAudioOutput();
  await audioContextOut!.resume();

  const volumeSlider = document.getElementById("volume") as HTMLInputElement;
  const volumeValue = document.getElementById("volumeValue") as HTMLSpanElement;

  volumeSlider.addEventListener("input", () => {
    const volume = Number(volumeSlider.value);

    setVolume(volume);
    volumeValue.textContent = `${Math.round(volume * 100)}%`;
  });

  
  await connectAudioServer();
  await startRecording();
});