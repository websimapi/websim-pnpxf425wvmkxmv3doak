import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { 
    BLOCK_HEIGHT, 
    ORIGINAL_BLOCK_SIZE,
    createBlock, 
    resizeBlock, 
    createOverhang, 
    removeObject 
} from './game-objects.js';
import { GoldenPulse } from './golden-pulse.js';

export class Game {
    constructor(scene, world, defaultMaterial, camera, callbacks, audioManager, text3DManager) {
        this.scene = scene;
        this.world = world;
        this.defaultMaterial = defaultMaterial;
        this.camera = camera;
        this.callbacks = callbacks;
        this.audioManager = audioManager;
        this.text3D = text3DManager;

        this.stack = [];
        this.overhangs = [];
        this.activeBlock = null;
        this.gameState = 'loading';
        this.perfectStreak = 0;
        this.goldenStreak = 0;
        this.isGoldenMode = false;
        this.hasRevive = false;
        this.reviveAnimation = { active: false };
        this.replayRecorder = null;
        this.gameOverAnimation = {
            active: false,
            startTime: 0,
            duration: 1500, // ms
            initialCamera: { y: 0, top: 0, lookAtY: 0 },
            targetCamera: { y: 0, top: 0, lookAtY: 0 }
        };
        this.towerCollapseCameraAnimation = {
            active: false,
            startTime: 0,
            duration: 4000,
            initialCameraPos: new THREE.Vector3(),
            collapseDone: false,
        };
        this.collapsingTowerBlocks = [];
        this.pulses = [];
        this.dropping = []; // slight drop animations
        this.manualOrbit = false;
        this.currentLookAtY = 0;
        this.baseCapAdded = false; // track if slanted base cap has been added
        this.firstFailFollow = null; // track special first fail overhang
        this.firstFailUsername = 'Player';
        this.voidEnterTime = null;
        this.typewriterStarted = false;
    }
    
    setManualOrbit(enabled) {
        this.manualOrbit = !!enabled;
    }

    start(replayRecorder) {
        this.replayRecorder = replayRecorder;
        this.addBlock(0, 0, ORIGINAL_BLOCK_SIZE, ORIGINAL_BLOCK_SIZE, 'base');
        this.spawnNewBlock();
        this.gameState = 'playing';
    }

    restart() {
        this.overhangs.forEach(o => removeObject(this.scene, this.world, o));
        this.stack.forEach(b => removeObject(this.scene, this.world, b));
        if (this.activeBlock) {
            this.scene.remove(this.activeBlock);
            this.activeBlock.geometry.dispose();
            this.activeBlock.material.dispose();
            this.activeBlock = null;
        }

        this.stack = [];
        this.overhangs = [];
        this.collapsingTowerBlocks = [];
        this.pulses = [];
        this.dropping = []; // slight drop animations
        this.manualOrbit = false;
        this.currentLookAtY = 0;
        this.towerCollapseCameraAnimation.active = false;
        this.towerCollapseCameraAnimation.collapseDone = false;
        this.perfectStreak = 0;
        this.goldenStreak = 0;
        this.isGoldenMode = false;
        this.hasRevive = false;
        this.callbacks.onStreakUpdate(0, false);
        this.replayRecorder = null;
        this.currentLookAtY = 0;

        this.camera.position.set(4, 4, 4);
        this.camera.lookAt(0, 0, 0);
    }

    getState() {
        return this.gameState;
    }

    getScore() {
        return this.stack.length > 0 ? this.stack.length - 1 : 0;
    }

    getReplayRecorder() {
        return this.replayRecorder;
    }

    setFirstFailUsername(name) {
        this.firstFailUsername = name || 'Player';
    }

    onPointerDown() {
        if (this.gameState === 'playing') {
            this.placeBlock();
        }
    }

    addBlock(x, z, width, depth, type) {
        const block = createBlock({
            x, z, width, depth, type,
            stack: this.stack,
            isGoldenMode: this.isGoldenMode
        });
        
        if (type === 'active') {
            this.activeBlock = block.mesh;
            this.scene.add(this.activeBlock);
        } else {
            const blockData = { mesh: block.mesh, width, depth, body: block.body };
            this.scene.add(block.mesh);
            if(block.body) {
                block.body.material = this.defaultMaterial;
                this.world.addBody(block.body);
            }

            // NOTE: Slanted cap is now only added AFTER you lose, not here.
            // If this is the base, we do nothing special during gameplay.
            this.stack.push(blockData);
        }
    }

    spawnNewBlock() {
        if (this.stack.length === 0) return;
        const prevBlock = this.stack[this.stack.length - 1];
        const direction = this.stack.length % 2 === 0 ? 'z' : 'x';
        const newWidth = prevBlock.width;
        const newDepth = prevBlock.depth;

        const x = direction === 'x' ? -2 : prevBlock.mesh.position.x;
        const z = direction === 'z' ? -2 : prevBlock.mesh.position.z;

        this.addBlock(x, z, newWidth, newDepth, 'active');
        this.activeBlock.userData.direction = direction;
        this.activeBlock.userData.speed = 0.02 + 0.0025 * (Math.pow(1.08, this.stack.length) - 1);
        this.activeBlock.position.y += 0.08; // hover slightly above tower
    }

    placeBlock() {
        if (!this.activeBlock || this.reviveAnimation.active) return;

        const prevBlock = this.stack[this.stack.length - 1];
        const direction = this.activeBlock.userData.direction;

        let overlap, overhangSide;
        let newWidth, newDepth;

        if (direction === 'x') {
            const activePos = this.activeBlock.position.x;
            const prevPos = prevBlock.mesh.position.x;
            overlap = prevBlock.width - Math.abs(activePos - prevPos);
            overhangSide = activePos > prevPos ? 1 : -1;
            newWidth = overlap;
            newDepth = prevBlock.depth;
        } else {
            const activePos = this.activeBlock.position.z;
            const prevPos = prevBlock.mesh.position.z;
            overlap = prevBlock.depth - Math.abs(activePos - prevPos);
            overhangSide = activePos > prevPos ? 1 : -1;
            newWidth = prevBlock.width;
            newDepth = overlap;
        }

        if (overlap < 0.01) { // Changed from <= to < to allow for perfect edge cases.
            if (this.hasRevive) {
                this.useRevive();
            } else {
                this.gameOver();
            }
            return;
        }

        const isPerfect = (direction === 'x' && newWidth >= prevBlock.width * 0.95) ||
                          (direction === 'z' && newDepth >= prevBlock.depth * 0.95);

        let newX = prevBlock.mesh.position.x;
        let newZ = prevBlock.mesh.position.z;

        if (isPerfect) {
            if (direction === 'x') newWidth = prevBlock.width;
            else newDepth = prevBlock.depth;
        } else {
             newX = (direction === 'x' ? (this.activeBlock.position.x + prevBlock.mesh.position.x) / 2 : prevBlock.mesh.position.x);
             newZ = (direction === 'z' ? (this.activeBlock.position.z + prevBlock.mesh.position.z) / 2 : prevBlock.mesh.position.z);
        }

        this.scene.remove(this.activeBlock);
        this.addBlock(newX, newZ, newWidth, newDepth, 'stacked');

        if (!isPerfect) {
            const overhang = createOverhang({
                scene: this.scene, world: this.world, activeBlock: this.activeBlock,
                newX, newZ, newWidth: prevBlock.width, newDepth: prevBlock.depth,
                overlap, overhangSide, defaultMaterial: this.defaultMaterial
            });
            if (overhang) this.overhangs.push(overhang);
        }

        this.handleStreak(isPerfect);

        // Keep a copy of the camera's lookAt vector before changing it.
        const currentLookAt = new THREE.Vector3();
        this.camera.getWorldDirection(currentLookAt);
        currentLookAt.multiplyScalar(10).add(this.camera.position);

        this.gameOverAnimation.initialCamera.lookAtY = currentLookAt.y;

        if (isPerfect) {
            const placed = this.stack[this.stack.length - 1];
            const yBottom = placed.mesh.position.y - BLOCK_HEIGHT / 2 + 0.001;
            this.pulses.push(new GoldenPulse(this.scene, new THREE.Vector3(newX, yBottom, newZ), placed.width, placed.depth));
        }

        if (isPerfect && this.isGoldenMode) {
             const placedBlock = this.stack[this.stack.length - 1];
             resizeBlock(placedBlock, placedBlock.width * 1.05, placedBlock.depth * 1.05, this.world, this.defaultMaterial);
        }

        const placedBlock = this.stack[this.stack.length - 1];
        const targetY = placedBlock.mesh.position.y;
        placedBlock.mesh.position.y += 0.08;
        if (placedBlock.body) placedBlock.body.position.y += 0.08;
        this.dropping.push({ block: placedBlock, targetY, startY: placedBlock.mesh.position.y, startTime: performance.now(), duration: 120 });

        this.activeBlock = null;
        this.callbacks.onScoreUpdate(this.stack.length - 1);
        this.audioManager.playSound('place', 0.8);
        this.spawnNewBlock();
    }
    
    handleStreak(isPerfect) {
        if (isPerfect) {
            let currentStreakCount;
            if (this.isGoldenMode) {
                this.goldenStreak++;
                currentStreakCount = this.goldenStreak;
                if (this.goldenStreak >= 5) {
                    this.resetStreaks();
                }
            } else {
                this.perfectStreak++;
                currentStreakCount = this.perfectStreak;
                if (this.perfectStreak >= 10 && !this.hasRevive) {
                    this.hasRevive = true;
                    // TODO: Add visual indicator for revive
                }
                if (this.perfectStreak >= 5) {
                    this.perfectStreak = 0;
                    this.isGoldenMode = true;
                }
            }
            this.callbacks.onStreakUpdate(currentStreakCount, this.isGoldenMode, true);
        } else {
            this.resetStreaks();
        }
    }

    resetStreaks() {
        this.perfectStreak = 0;
        this.goldenStreak = 0;
        this.isGoldenMode = false;
        // Don't reset revive here, it's a one-time reward per streak
        this.callbacks.onStreakUpdate(0, false, false);
    }

    useRevive() {
        if (!this.activeBlock) return;
        this.hasRevive = false;

        const prevBlock = this.stack[this.stack.length - 1];
        const blockToRevive = this.activeBlock;
        this.activeBlock = null;

        // Animate the block falling off...
        const shape = new CANNON.Box(new CANNON.Vec3(blockToRevive.geometry.parameters.width / 2, BLOCK_HEIGHT / 2, blockToRevive.geometry.parameters.depth / 2));
        const body = new CANNON.Body({ mass: 1, shape, position: new CANNON.Vec3().copy(blockToRevive.position) });
        body.velocity.y = -2;
        this.world.addBody(body);
        const overhang = { mesh: blockToRevive, body, spawnTime: Date.now() };
        this.overhangs.push(overhang);
        this.audioManager.playSound('fail', 0.5);

        // Then bring it back up for a perfect placement
        this.reviveAnimation = {
            active: true,
            startTime: performance.now(),
            duration: 1500,
            block: blockToRevive,
            startPos: blockToRevive.position.clone(),
            endPos: new THREE.Vector3(prevBlock.mesh.position.x, prevBlock.mesh.position.y + BLOCK_HEIGHT + 0.08, prevBlock.mesh.position.z)
        };
        
        // Remove from physics world during animation
        this.world.removeBody(body);
        const overhangIndex = this.overhangs.indexOf(overhang);
        if (overhangIndex > -1) this.overhangs.splice(overhangIndex, 1);
        
        // After animation, place perfectly
        setTimeout(() => {
            this.reviveAnimation.active = false;
            this.scene.remove(blockToRevive);

            this.addBlock(prevBlock.mesh.position.x, prevBlock.mesh.position.z, prevBlock.width, prevBlock.depth, 'stacked');
            this.handleStreak(true); // Grant a perfect for the revive
            const placed = this.stack[this.stack.length - 1];
            const yBottom = placed.mesh.position.y - BLOCK_HEIGHT / 2 + 0.001;
            this.pulses.push(new GoldenPulse(this.scene, new THREE.Vector3(placed.mesh.position.x, yBottom, placed.mesh.position.z), placed.width, placed.depth));

            this.callbacks.onScoreUpdate(this.stack.length - 1);
            this.audioManager.playSound('place', 0.8);
            this.spawnNewBlock();
        }, this.reviveAnimation.duration);
    }

    gameOver() {
        if (this.gameState === 'gameover') return;

        const score = this.getScore();
        this.gameState = 'gameover';
        this.audioManager.playSound('fail');
        this.resetStreaks();

        if (this.activeBlock) {
            const { width, depth } = this.activeBlock.geometry.parameters;
            const shape = new CANNON.Box(new CANNON.Vec3(width / 2, BLOCK_HEIGHT / 2, depth / 2));
            const body = new CANNON.Body({ mass: 1, shape, position: new CANNON.Vec3().copy(this.activeBlock.position) });
            body.velocity.x = this.activeBlock.userData.speed * 50;
            body.material = this.defaultMaterial;
            body.collisionFilterGroup = 1; body.collisionFilterMask = 1;
            this.world.addBody(body);
            const oh = { mesh: this.activeBlock, body, spawnTime: Date.now(), originalColor: this.activeBlock.material.color.clone() };
            this.overhangs.push(oh);
            this.activeBlock = null;

            if (score === 0) {
                oh.preserve = true; // do not delete while falling
                this.firstFailFollow = oh;
                const ground = this.scene.getObjectByName("shadowGround");
                if (ground) ground.visible = false;
                this.callbacks.onFirstFail();
                return; // skip normal collapse flow
            }
        }

        const towerHeight = score * BLOCK_HEIGHT;
        const currentFrustumHeight = this.camera.top * 2;
        const triggerCollapse = () => {
            this.triggerTowerCollapse();
        };

        if (towerHeight > currentFrustumHeight * 0.9) { // if tower is taller than 90% of view
            this.gameOverAnimation.active = true;
            this.gameOverAnimation.startTime = Date.now();
            this.gameOverAnimation.initialCamera.y = this.camera.position.y;
            this.gameOverAnimation.initialCamera.top = this.camera.top;
            
            this.gameOverAnimation.targetCamera.top = (towerHeight + 1.5) / 2; // Add more padding
            this.gameOverAnimation.targetCamera.y = towerHeight / 2 + 4;
            this.gameOverAnimation.targetCamera.lookAtY = towerHeight / 2;

            setTimeout(() => {
                this.gameOverAnimation.active = false;
                triggerCollapse();
            }, this.gameOverAnimation.duration + 500); // 500ms pause after animation
        } else {
            setTimeout(() => {
                triggerCollapse();
            }, 1000); // 1s pause for short towers
        }
    }

    triggerTowerCollapse() {
        if (this.stack.length <= 2) {
            // If tower is too short to collapse, end game immediately.
            this.callbacks.onGameOver(this.getScore());
            return;
        }

        // Ensure the base is slanted only now (after losing) to encourage tipping
        this.addSlantedCapToBase();

        // Pick a block near the bottom to be the trigger
        const triggerIndex = Math.min(2, Math.max(1, Math.floor(this.stack.length / 4)));
        const triggerBlock = this.stack[triggerIndex];
        if (!triggerBlock || !triggerBlock.body) { //
            // If tower is too short to collapse, end game immediately.
            this.callbacks.onGameOver(this.getScore());
            return;
        }

        // Make all blocks from the trigger block upwards dynamic
        this.collapsingTowerBlocks = this.stack.slice(triggerIndex);

        // >>> UPDATED COLLAPSE PHYSICS <<<
        const towerSize = this.collapsingTowerBlocks.length;
        const isEven = this.stack.length % 2 === 0;
        const tiltAxis = isEven ? new CANNON.Vec3(0, 0, 1) : new CANNON.Vec3(1, 0, 0);
        const lateralDir = isEven ? new CANNON.Vec3(0.8, 0, 0) : new CANNON.Vec3(0, 0, 0.8);

        this.collapsingTowerBlocks.forEach((block, i) => {
            if (!block.body) return; // Should not happen for stacked blocks

            // Change body from static to dynamic
            block.body.type = CANNON.Body.DYNAMIC;
            block.body.mass = 1;
            block.body.updateMassProperties();
            block.body.wakeUp();

            // Reduce damping to allow easy tipping/falling
            block.body.linearDamping = 0.02;
            block.body.angularDamping = 0.01;
            block.body.allowSleep = false;

            // Scale forces based on position in the collapsing tower (bottom gets more)
            const depthFactor = (towerSize - i) / towerSize; // bottom ~1, top ~small
            const baseAngular = 1.6 + towerSize * 0.25;      // scales with tower height
            const bottomBoost = i === 0 ? 8.0 : 1.0;         // strong push on the first (bottom-most collapsing) block
            const angVel = Math.min(12, baseAngular * depthFactor * bottomBoost);

            // Apply angular velocity to tilt the tower
            block.body.angularVelocity.set(
                tiltAxis.x * angVel,
                tiltAxis.y * angVel,
                tiltAxis.z * angVel
            );

            // Apply a lateral impulse at the top to encourage tipping
            const topPoint = new CANNON.Vec3(0, BLOCK_HEIGHT / 2, 0);
            const impulseStrength = Math.max(1.5, towerSize * 0.6) * depthFactor * bottomBoost;
            const nudge = new CANNON.Vec3(lateralDir.x * impulseStrength, 0, lateralDir.z * impulseStrength);
            block.body.applyImpulse(nudge, topPoint);

            // Give upper blocks a slight drift to avoid perfect stacking stability
            if (i > 0) {
                block.body.velocity.x += lateralDir.x * 0.6 * depthFactor;
                block.body.velocity.z += lateralDir.z * 0.6 * depthFactor;
            }

            // Move the dynamic block to the overhangs list for cleanup
            this.overhangs.push({
                mesh: block.mesh,
                body: block.body,
                spawnTime: Date.now(),
                originalColor: block.mesh.material.color.clone(),
                isTowerCollapse: true // Flag to prevent shattering
            });
        });

        // Remove the collapsed blocks from the main stack
        this.stack.splice(triggerIndex);

        // Activate camera follow animation
        this.towerCollapseCameraAnimation.active = true;
        this.towerCollapseCameraAnimation.startTime = Date.now();
        this.towerCollapseCameraAnimation.initialCameraPos.copy(this.camera.position);
        this.towerCollapseCameraAnimation.collapseDone = false;

        // Hide ground plane for the fall into the void
        const ground = this.scene.getObjectByName("shadowGround");
        if (ground) {
            ground.visible = false;
        }
    }

    update() {
        if (this.gameState === 'playing' && this.activeBlock) {
            this.updateActiveBlock();
        }
        if (this.reviveAnimation.active) {
            this.updateReviveAnimation();
        }
        if (this.gameState === 'gameover' && this.gameOverAnimation.active) {
            this.updateGameOverAnimation();
        }
        if (this.firstFailFollow) {
            // Lock camera on the single falling block and apply void darkness
            const p = this.firstFailFollow.mesh.position;
            this.camera.lookAt(p.x, p.y, p.z);
            const darkness = THREE.MathUtils.clamp((-(p.y + 1)) / 20, 0, 1);
            this.scene.userData.sky.setDarkness(darkness);
            if (darkness > 0.1) this.scene.fog = null; // Disable fog in the void

            // Detect entering void threshold once, then start timer
            if (this.voidEnterTime === null && p.y < -3) {
                this.voidEnterTime = performance.now();
            }

            // Start the typewriter sequence 3s after entering void
            if (!this.typewriterStarted && this.voidEnterTime !== null && performance.now() - this.voidEnterTime > 3000) {
                this.typewriterStarted = true;
                const lines = [
                    `${this.firstFailUsername}....`,
                    `You failed to achive ANYTHING....`,
                    `Maybe this game isnt for you....`,
                    `Try again?`
                ];
                // Follow the current falling block
                this.text3D.startFailTypewriter(lines, () => this.firstFailFollow?.mesh?.position || new THREE.Vector3(), this.camera);
            }

            // Update active typewriter if any
            this.text3D.updateFailTypewriter(this.camera);
        } else if (this.towerCollapseCameraAnimation.active) {
            this.updateTowerCollapseCamera();
        }
        this.updateOverhangs();
        // Golden pulse updates
        if (this.pulses.length) {
            this.pulses = this.pulses.filter(p => { p.update(); return p.isAlive(); });
        }
        // drop easing
        if (this.dropping.length) {
            const now = performance.now();
            this.dropping = this.dropping.filter(d => {
                const t = Math.min(1, (now - d.startTime) / d.duration);
                const e = 1 - Math.pow(1 - t, 3);
                const y = d.startY + (d.targetY - d.startY) * e;
                d.block.mesh.position.y = y;
                if (d.block.body) d.block.body.position.y = y;
                return t < 1;
            });
        }
    }

    updateReviveAnimation() {
        const t = (performance.now() - this.reviveAnimation.startTime) / this.reviveAnimation.duration;
        const progress = Math.min(1, t);
        const ease = 1 - Math.pow(1 - progress, 3); // easeOutCubic

        const { block, startPos, endPos } = this.reviveAnimation;
        block.position.lerpVectors(startPos, endPos, ease);

        // Add a little arc
        block.position.y += Math.sin(progress * Math.PI) * 1.5;
    }

    updateActiveBlock() {
        const speed = this.activeBlock.userData.speed;
        if (this.activeBlock.userData.direction === 'x') {
            this.activeBlock.position.x += speed;
            if (this.activeBlock.position.x > 2 || this.activeBlock.position.x < -2) {
                this.activeBlock.userData.speed *= -1;
            }
        } else {
            this.activeBlock.position.z += speed;
            if (this.activeBlock.position.z > 2 || this.activeBlock.position.z < -2) {
                this.activeBlock.userData.speed *= -1;
            }
        }

        if (this.manualOrbit) return; // skip auto camera when orbiting

        const targetCameraY = BLOCK_HEIGHT * this.stack.length + 4;
        this.camera.position.y += (targetCameraY - this.camera.position.y) * 0.1;

        const lookAtY = (this.stack.length > 10) ? BLOCK_HEIGHT * (this.stack.length - 5) : BLOCK_HEIGHT * this.stack.length * 0.5;
        this.currentLookAtY = lookAtY;
        this.camera.lookAt(0, lookAtY, 0);
        this.gameOverAnimation.initialCamera.lookAtY = lookAtY;
    }

    updateGameOverAnimation() {
        const elapsed = Date.now() - this.gameOverAnimation.startTime;
        let progress = elapsed / this.gameOverAnimation.duration;
        progress = Math.min(progress, 1);
        // Ease out quint
        progress = 1 - Math.pow(1 - progress, 5);

        const { initialCamera, targetCamera } = this.gameOverAnimation;
        
        // Interpolate camera position
        const newY = initialCamera.y + (targetCamera.y - initialCamera.y) * progress;
        this.camera.position.y = newY;

        // Interpolate lookAt
        const newLookAtY = initialCamera.lookAtY + (targetCamera.lookAtY - initialCamera.lookAtY) * progress;
        this.camera.lookAt(0, newLookAtY, 0);

        // Interpolate frustum size (zoom)
        const newTop = initialCamera.top + (targetCamera.top - initialCamera.top) * progress;
        const aspect = window.innerWidth / window.innerHeight;
        this.camera.top = newTop;
        this.camera.bottom = -newTop;
        this.camera.left = -newTop * aspect;
        this.camera.right = newTop * aspect;
        this.camera.updateProjectionMatrix();
    }

    updateOverhangs() {
        const newOverhangs = [];
        for (const overhang of this.overhangs) {
            if (this.handleStuckOrFallen(overhang)) {
                newOverhangs.push(overhang);
            }
        }
        this.overhangs = newOverhangs;
    }

    updateTowerCollapseCamera() {
        if (this.towerCollapseCameraAnimation.collapseDone) {
            return;
        }

        if (this.collapsingTowerBlocks.length === 0) {
            this.towerCollapseCameraAnimation.active = false;
            // Prevent this from being called multiple times
            if (!this.towerCollapseCameraAnimation.collapseDone) {
                this.towerCollapseCameraAnimation.collapseDone = true;
                // All blocks have fallen, now call gameOver callback
                setTimeout(() => {
                    this.callbacks.onGameOver(this.getScore());
                }, 1000); // Small delay to let camera settle
            }
            return;
        }

        const centerOfMass = new THREE.Vector3();
        this.collapsingTowerBlocks.forEach(block => {
            centerOfMass.add(block.mesh.position);
        });
        centerOfMass.divideScalar(this.collapsingTowerBlocks.length);
        
        // Point camera at falling blocks without moving it
        this.camera.lookAt(centerOfMass);

        // Update sky darkness based on how deep blocks have fallen (void effect)
        let minY = Infinity;
        this.collapsingTowerBlocks.forEach(b => { if (b.mesh.position.y < minY) minY = b.mesh.position.y; });
        const darkness = THREE.MathUtils.clamp((-(minY + 1)) / 20, 0, 1);
        this.scene.userData.sky.setDarkness(darkness);
        if (darkness > 0.1) this.scene.fog = null; // Disable fog during deep fall

        // Ground plane is now hidden, so no need to update its position
    }

    handleStuckOrFallen(overhang) {
        overhang.mesh.position.copy(overhang.body.position);
        overhang.mesh.quaternion.copy(overhang.body.quaternion);

        // Particle logic
        if (overhang.life !== undefined) {
            overhang.life--;
            if (overhang.life <= 0 || overhang.mesh.position.y < -10) {
                removeObject(this.scene, this.world, overhang);
                return false;
            }
            return true;
        }

        if (overhang.preserve) {
            return true; // never delete during first-fail sequence
        }

        // Off-screen cleanup
        if (overhang.mesh.position.y < -50) { // Increased fall distance
            if (overhang.isTowerCollapse) {
                // Remove from the tracking array if it's a tower block
                const index = this.collapsingTowerBlocks.findIndex(b => b.mesh === overhang.mesh);
                if (index > -1) {
                    this.collapsingTowerBlocks.splice(index, 1);
                }
            }
            removeObject(this.scene, this.world, overhang);
            return false;
        }

        // Stuck logic
        const timeSinceSpawn = Date.now() - overhang.spawnTime;
        const hasntFallenMuch = overhang.body.position.y >= overhang.mesh.position.y - 0.3;

        if (timeSinceSpawn > 1500 && hasntFallenMuch && !overhang.isTowerCollapse) {
            removeObject(this.scene, this.world, overhang);
            return false;
        }

        return true;
    }

    // Add a thin, slightly tilted cap to the top of the base only after losing
    addSlantedCapToBase() {
        if (this.baseCapAdded) return;
        const base = this.stack[0];
        if (!base || !base.mesh) return;

        const baseHeight = base.mesh.geometry.parameters.height || 20;
        const capHeight = Math.max(0.04, BLOCK_HEIGHT * 0.5);
        const tiltAngle = 0.12; // ~7 degrees

        const capGeom = new THREE.BoxGeometry(base.width, capHeight, base.depth);
        const capMat = new THREE.MeshLambertMaterial({ color: base.mesh.material.color.clone() });
        const capMesh = new THREE.Mesh(capGeom, capMat);
        capMesh.castShadow = true;
        capMesh.receiveShadow = true;

        capMesh.position.set(
            base.mesh.position.x,
            base.mesh.position.y + (baseHeight / 2) + (capHeight / 2),
            base.mesh.position.z
        );
        // Tilt around Z so the slope runs along X
        capMesh.rotation.z = tiltAngle;

        this.scene.add(capMesh);

        // Physics body for the tilted cap
        const capShape = new CANNON.Box(new CANNON.Vec3(base.width / 2, capHeight / 2, base.depth / 2));
        const capBody = new CANNON.Body({
            mass: 0,
            shape: capShape,
            position: new CANNON.Vec3(capMesh.position.x, capMesh.position.y, capMesh.position.z),
            material: this.defaultMaterial
        });
        capBody.quaternion.setFromEuler(capMesh.rotation.x, capMesh.rotation.y, capMesh.rotation.z, 'XYZ');
        capBody.collisionFilterGroup = 1;
        capBody.collisionFilterMask = 1;
        this.world.addBody(capBody);

        // Attach for cleanup
        if (!base.mesh.userData.extraParts) base.mesh.userData.extraParts = [];
        base.mesh.userData.extraParts.push({ mesh: capMesh, body: capBody });

        this.baseCapAdded = true;
    }
}