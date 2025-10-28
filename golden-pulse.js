import * as THREE from 'three';

export class GoldenPulse {
    constructor(scene, position, baseWidth, baseDepth) {
        this.scene = scene;
        this.start = performance.now();
        this.duration = 600;
        const geom = new THREE.PlaneGeometry(1, 1);
        this.material = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
            uniforms: { u_time: { value: 0 }, u_duration: { value: this.duration }, u_color: { value: new THREE.Color(0xFFD700) } },
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
                }
            `,
            fragmentShader: `
                uniform float u_time, u_duration; uniform vec3 u_color;
                varying vec2 vUv;
                void main() {
                    float t = clamp(u_time / u_duration, 0.0, 1.0);
                    vec2 uv = vUv * 2.0 - 1.0;
                    float ringThickness = 0.12;
                    float edge = max(abs(uv.x), abs(uv.y));
                    float outer = smoothstep(1.0, 1.0 - ringThickness, edge);
                    float inner = smoothstep(1.0 - ringThickness*1.6, 1.0 - ringThickness, edge);
                    float ring = clamp(outer - inner, 0.0, 1.0);
                    float alpha = (1.0 - t) * 0.9 * ring;
                    gl_FragColor = vec4(u_color, alpha);
                }
            `
        });
        this.mesh = new THREE.Mesh(geom, this.material);
        this.mesh.rotation.x = -Math.PI / 2;
        this.mesh.position.copy(position);
        this.mesh.castShadow = true; // Enable shadow casting
        this.baseWidth = baseWidth; this.baseDepth = baseDepth;
        scene.add(this.mesh);
    }
    update() {
        const now = performance.now();
        const elapsed = now - this.start;
        this.material.uniforms.u_time.value = elapsed;
        const scale = 1 + (elapsed / this.duration) * 2.5;
        this.mesh.scale.set(this.baseWidth * scale, this.baseDepth * scale, 1);
        if (elapsed >= this.duration) this.dispose();
    }
    isAlive() { return this.mesh && this.mesh.parent; }
    dispose() {
        this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.material.dispose();
    }
}