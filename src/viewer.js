import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

export class Viewer {
    constructor(containerId) {
        this.container = document.getElementById(containerId);
        if (!this.container) throw new Error(`Container ${containerId} not found`);
        window.viewer = this; // Expose for debugging

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x0a0f1e); 

        this.camera = new THREE.PerspectiveCamera(45, this.container.clientWidth / this.container.clientHeight, 0.1, 1000);
        this.camera.position.set(10, 10, 10);

        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
        this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.container.appendChild(this.renderer.domElement);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.05;

        // Transform Controls
        this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
        this.transformControls.addEventListener('dragging-changed', (event) => {
            this.controls.enabled = !event.value;
        });
        this.scene.add(this.transformControls.getHelper());

        this.setupLights();
        this.setupGround();

        // Setup loaders
        this.gltfLoader = new GLTFLoader();
        this.dracoLoader = new DRACOLoader();
        this.dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
        this.gltfLoader.setDRACOLoader(this.dracoLoader);

        this.models = [];
        this.raycaster = new THREE.Raycaster();
        this.mouse = new THREE.Vector2();

        window.addEventListener('resize', this.onWindowResize.bind(this));
        this.container.addEventListener('pointerdown', this.onPointerDown.bind(this));

        this.animate = this.animate.bind(this);
        this.animate();
    }

    onPointerDown(event) {
        const rect = this.container.getBoundingClientRect();
        this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        this.raycaster.setFromCamera(this.mouse, this.camera);
        
        // 1. Check if we hit the gizmo first - if so, ignore selection logic
        const gizmoIntersects = this.raycaster.intersectObjects([this.transformControls.getHelper()], true);
        if (gizmoIntersects.length > 0) return;

        // 2. Find if we clicked on any models
        const intersects = this.raycaster.intersectObjects(this.models, true);
        
        if (intersects.length > 0) {
            // Find root model
            let object = intersects[0].object;
            while (object.parent && !this.models.includes(object)) {
                object = object.parent;
            }
            if (this.models.includes(object)) {
                this.transformControls.attach(object);
            }
        } else {
            // Deselect if clicking empty space
            this.transformControls.detach();
        }
    }

    setupLights() {
        this.scene.add(new THREE.AmbientLight(0xffffff, 0.8));
        const dirLight = new THREE.DirectionalLight(0xffffff, 2.5);
        dirLight.position.set(10, 20, 10);
        this.scene.add(dirLight);

        const pointLight = new THREE.PointLight(0x4f46e5, 20, 50);
        pointLight.position.set(-10, 5, -10);
        this.scene.add(pointLight);
    }

    setupGround() {
        // Invisible plane for raycasting
        const geometry = new THREE.PlaneGeometry(200, 200);
        geometry.rotateX(-Math.PI / 2);
        this.ground = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ visible: false }));
        this.scene.add(this.ground);
    }

    onWindowResize() {
        this.camera.aspect = this.container.clientWidth / this.container.clientHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    }

    animate() {
        requestAnimationFrame(this.animate);
        this.controls.update();
        this.renderer.render(this.scene, this.camera);
    }

    disposeModel(model) {
        model.traverse((child) => {
            if (child.isMesh) {
                if (child.geometry) child.geometry.dispose();
                if (child.material) {
                    if (Array.isArray(child.material)) child.material.forEach(m => m.dispose());
                    else child.material.dispose();
                }
            }
        });
        this.scene.remove(model);
    }

    clearScene() {
        this.transformControls.detach();
        this.models.forEach(m => this.disposeModel(m));
        this.models = [];
    }

    async addModel(url, screenPos = null, autoFit = false, name = 'Unnamed') {
        return new Promise((resolve, reject) => {
            this.gltfLoader.load(url, (gltf) => {
                const model = gltf.scene;
                
                // Initialize position
                if (screenPos) {
                    const worldPos = this.getGroundPosition(screenPos.x, screenPos.y);
                    if (worldPos) model.position.copy(worldPos);
                } else {
                    // Center and fit if requested (Optimizer mode)
                    if (autoFit) {
                        const box = new THREE.Box3().setFromObject(model);
                        const center = box.getCenter(new THREE.Vector3());
                        const size = box.getSize(new THREE.Vector3());
                        
                        model.position.x += (model.position.x - center.x);
                        model.position.y += (model.position.y - center.y);
                        model.position.z += (model.position.z - center.z);
                        
                        const maxDim = Math.max(size.x, size.y, size.z);
                        const fov = this.camera.fov * (Math.PI / 180);
                        let cameraZ = Math.abs(maxDim / 2 / Math.tan(fov / 2));
                        cameraZ *= 1.5; 
                        
                        this.camera.position.set(maxDim * 0.5, maxDim * 0.5, cameraZ);
                        this.controls.target.set(0, 0, 0);
                        this.controls.update();
                    } else {
                        model.position.set(0, 0, 0);
                    }
                }

                this.scene.add(model);
                this.models.push(model);
                
                // Automatically select the newly added model
                this.transformControls.attach(model);

                let polyCount = 0;
                model.traverse((child) => {
                    if (child.isMesh && child.geometry) {
                        polyCount += (child.geometry.index ? child.geometry.index.count : child.geometry.attributes.position.count) / 3;
                    }
                });

                resolve({ model, polyCount: Math.round(polyCount), name });
            }, undefined, reject);
        });
    }

    selectModelByIndex(index) {
        if (index >= 0 && index < this.models.length) {
            this.transformControls.attach(this.models[index]);
            return this.models[index];
        } else {
            this.transformControls.detach();
            return null;
        }
    }

    getGroundPosition(clientX, clientY) {
        const rect = this.container.getBoundingClientRect();
        this.mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;

        this.raycaster.setFromCamera(this.mouse, this.camera);
        const intersects = this.raycaster.intersectObject(this.ground);
        return intersects.length > 0 ? intersects[0].point : null;
    }
}
