import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { Sky } from './sky.js';

export function setupScene() {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xd0e7f9, 6, 30);
    const world = new CANNON.World({
        gravity: new CANNON.Vec3(0, -9.82, 0),
        allowSleep: true,
    });
    world.broadphase = new CANNON.SAPBroadphase(world);
    world.solver.iterations = 30;

    const defaultMaterial = new CANNON.Material('default');
    const contactMaterial = new CANNON.ContactMaterial(defaultMaterial, defaultMaterial, {
        friction: 0.4,
        restitution: 0.3,
    });
    world.addContactMaterial(contactMaterial);
    world.defaultContactMaterial = contactMaterial;

    const hemiLight = new THREE.HemisphereLight(0xB1E1FF, 0x444444, 0.8);
    hemiLight.position.set(0, 20, 0);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight.position.set(15, 20, 10);
    dirLight.castShadow = true;
    dirLight.shadow.camera.top = 15;
    dirLight.shadow.camera.bottom = -15;
    dirLight.shadow.camera.left = -15;
    dirLight.shadow.camera.right = 15;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    scene.add(dirLight);

    const aspect = window.innerWidth / window.innerHeight;
    const frustumSize = 4;
    const camera = new THREE.OrthographicCamera(frustumSize * aspect / -2, frustumSize * aspect / 2, frustumSize / 2, frustumSize / -2, 1, 100);
    camera.position.set(4, 4, 4);
    camera.lookAt(0, 0, 0);
    scene.add(camera);

    const canvas = document.getElementById('game-canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 1); // Black background

    const uiScene = new THREE.Scene();
    const uiCamera = new THREE.OrthographicCamera(
        -window.innerWidth / 2,
        window.innerWidth / 2,
        window.innerHeight / 2,
        -window.innerHeight / 2,
        1,
        1000
    );
    uiCamera.position.z = 10;
    
    // Setup sky in its own scene
    const sky = new Sky();
    const skyScene = new THREE.Scene();
    skyScene.add(sky.mesh);
    const skyCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    
    // Shadow-only ground
    const groundMaterial = new THREE.ShadowMaterial({ opacity: 0.35 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -9.5;
    ground.receiveShadow = true;
    ground.name = "shadowGround"; // Give ground a name for easy access
    scene.add(ground);

    scene.userData.sky = sky; // Store sky instance for game logic access

    return { scene, world, camera, renderer, defaultMaterial, uiScene, uiCamera, sky, skyScene, skyCamera };
}