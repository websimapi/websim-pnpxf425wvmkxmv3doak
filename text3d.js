import * as THREE from 'three';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';

export class Text3DManager {
    constructor(scene, camera) {
        this.scene = scene;
        this.camera = camera;
        this.font = null;
        this.scoreMesh = null; this.scoreShadow = null;
        this.loader = new FontLoader();
        this.loader.load('https://unpkg.com/three@0.160.0/examples/fonts/helvetiker_regular.typeface.json', f => { this.font = f; });
        this.lastScore = 0;
        this.lastLookAtY = 0;

        // Typewriter state
        this.failTW = null;
    }

    updateScore(score, lookAtY = 0) {
        this.lastScore = score;
        this.lastLookAtY = lookAtY;
        if (!this.font) return;
        const text = String(score);
        const geom = new TextGeometry(text, { font: this.font, size: 0.5, height: 0.08, curveSegments: 8, bevelEnabled: false });
        geom.computeBoundingBox();
        const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.1, roughness: 0.4 });
        const posY = lookAtY + 1.6;

        if (!this.scoreMesh) {
            this.scoreMesh = new THREE.Mesh(geom, mat);
            this.scoreMesh.castShadow = true;
            this.scoreMesh.position.set(0, posY, 0);
            this.scoreMesh.rotation.y = Math.PI / 8;
            this.scene.add(this.scoreMesh);

            const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 });
            this.scoreShadow = new THREE.Mesh(geom.clone(), shadowMat);
            this.scoreShadow.position.copy(this.scoreMesh.position).add(new THREE.Vector3(0.02, -0.02, 0.02));
            this.scoreShadow.rotation.copy(this.scoreMesh.rotation);
            this.scoreShadow.scale.set(1.03, 1.03, 1.03);
            this.scene.add(this.scoreShadow);
        } else {
            this.scoreMesh.geometry.dispose();
            this.scoreMesh.geometry = geom;
            this.scoreMesh.position.y = posY;
            this.scoreShadow.geometry.dispose();
            this.scoreShadow.geometry = geom.clone();
            this.scoreShadow.position.copy(this.scoreMesh.position).add(new THREE.Vector3(0.02, -0.02, 0.02));
        }
        this.scoreMesh.lookAt(this.camera.position);
        this.scoreShadow.quaternion.copy(this.scoreMesh.quaternion);
    }

    showPerfect(count, isGolden) {
        if (!this.font || count <= 0) return;
        const text = `Perfect! x${count}`;
        const size = 0.35 + (count - 1) * 0.05;
        const geom = new TextGeometry(text, { font: this.font, size, height: 0.06, curveSegments: 8, bevelEnabled: false });
        const color = isGolden ? 0xFFD700 : 0xffffff;
        const mat = new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.2 });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.castShadow = true;
        const y = this.lastLookAtY + 0.5;
        mesh.position.set(0, y, 0);
        mesh.rotation.y = -Math.PI / 12;
        this.scene.add(mesh);

        const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3 });
        const shadow = new THREE.Mesh(geom.clone(), shadowMat);
        shadow.position.copy(mesh.position).add(new THREE.Vector3(0.02, -0.02, 0.02));
        shadow.rotation.copy(mesh.rotation);
        shadow.scale.set(1.02, 1.02, 1.02);
        this.scene.add(shadow);

        mesh.lookAt(this.camera.position);
        shadow.quaternion.copy(mesh.quaternion);

        const start = performance.now(), dur = 900;
        const tick = () => {
            const t = (performance.now() - start) / dur;
            if (t >= 1) {
                this.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose();
                this.scene.remove(shadow); shadow.geometry.dispose(); shadow.material.dispose();
                return;
            }
            const s = 1 + t * 0.6;
            const currentScale = 1 + (count - 1) * 0.1;
            mesh.scale.set(s * currentScale, s * currentScale, s * currentScale);
            shadow.scale.set(s * currentScale * 1.02, s * currentScale * 1.02, s * currentScale * 1.02);
            mesh.material.emissiveIntensity = 0.6 * (1 - t);
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }

    // ---- Cinematic Typewriter for first fail ----
    startFailTypewriter(lines, getTargetPos, camera) {
        if (!this.font) return;
        this.failTW = {
            lines,
            getTargetPos,
            camera,
            index: 0,
            charCount: 0,
            state: 'typing', // typing -> hold -> fading
            lineStart: performance.now(),
            holdDuration: 1200,
            fadeDuration: 700,
            typeDelay: 30, // ms per char
            lastTypeTs: 0,
            mesh: null,
            shadow: null,
            baseOffset: new THREE.Vector3(0.6, 0.8, 0), // slight right and above
            floatStart: performance.now(),
            size: 0.42
        };
        this._createTypewriterMeshes('');
    }

    _createTypewriterMeshes(text) {
        this._disposeTypewriterMeshes();

        const size = this.failTW.size;
        const geom = new TextGeometry(text || ' ', { font: this.font, size, height: 0.05, curveSegments: 8, bevelEnabled: false });
        const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.25, roughness: 0.4, metalness: 0.1 });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.castShadow = true;

        const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 });
        const shadow = new THREE.Mesh(geom.clone(), shadowMat);

        this.failTW.mesh = mesh;
        this.failTW.shadow = shadow;
        this.scene.add(mesh);
        this.scene.add(shadow);
    }

    _disposeTypewriterMeshes() {
        if (this.failTW?.mesh) {
            this.scene.remove(this.failTW.mesh);
            this.failTW.mesh.geometry.dispose();
            this.failTW.mesh.material.dispose();
            this.failTW.mesh = null;
        }
        if (this.failTW?.shadow) {
            this.scene.remove(this.failTW.shadow);
            this.failTW.shadow.geometry.dispose();
            this.failTW.shadow.material.dispose();
            this.failTW.shadow = null;
        }
    }

    updateFailTypewriter(camera) {
        if (!this.failTW || !this.font) return;
        const tw = this.failTW;
        const now = performance.now();

        // Current full line
        const fullLine = tw.lines[tw.index];

        // Typing logic
        if (tw.state === 'typing') {
            if (now - tw.lastTypeTs >= tw.typeDelay && tw.charCount < fullLine.length) {
                tw.charCount++;
                tw.lastTypeTs = now;
                const currentText = fullLine.slice(0, tw.charCount);
                this._createTypewriterMeshes(currentText);
            }
            if (tw.charCount >= fullLine.length) {
                tw.state = 'hold';
                tw.lineStart = now;
            }
        } else if (tw.state === 'hold') {
            if (now - tw.lineStart >= tw.holdDuration) {
                tw.state = 'fading';
                tw.lineStart = now;
            }
        } else if (tw.state === 'fading') {
            const t = THREE.MathUtils.clamp((now - tw.lineStart) / tw.fadeDuration, 0, 1);
            if (tw.mesh) {
                tw.mesh.material.emissiveIntensity = 0.25 * (1 - t);
                tw.mesh.material.opacity = 1 - t;
                tw.mesh.material.transparent = true;
            }
            if (tw.shadow) {
                tw.shadow.material.opacity = 0.35 * (1 - t);
            }
            if (t >= 1) {
                // proceed to next line
                this._disposeTypewriterMeshes();
                tw.index++;
                tw.charCount = 0;
                tw.state = tw.index < tw.lines.length ? 'typing' : 'done';
            }
        }

        // Position and orient - follow target, float and look at camera
        if (tw.state !== 'done' && tw.mesh && tw.shadow) {
            const targetPos = tw.getTargetPos();
            const floatY = Math.sin((now - tw.floatStart) * 0.002) * 0.25;
            const pos = new THREE.Vector3().copy(targetPos).add(new THREE.Vector3(tw.baseOffset.x, tw.baseOffset.y + floatY, tw.baseOffset.z));

            tw.mesh.position.copy(pos);
            tw.shadow.position.copy(pos).add(new THREE.Vector3(0.02, -0.02, 0.02));

            tw.mesh.lookAt(camera.position);
            tw.shadow.quaternion.copy(tw.mesh.quaternion);

            // subtle rotation for cinematic feel
            tw.mesh.rotation.y += 0.002;
            tw.shadow.rotation.y = tw.mesh.rotation.y;
        }

        // Cleanup at end
        if (tw.state === 'done') {
            this._disposeTypewriterMeshes();
            this.failTW = null;
        }
    }
}