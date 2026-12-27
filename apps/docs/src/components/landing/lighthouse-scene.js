import {
	WebGLRenderer,
	PCFShadowMap,
	Scene,
	OrthographicCamera,
	DirectionalLight,
	HemisphereLight,
	BoxGeometry,
	MeshLambertMaterial,
	MeshBasicMaterial,
	Object3D,
	InstancedMesh,
	Color,
	Vector3,
} from "three";

import { mountTrip } from "./guide-trip.ts";

const waveHeight = (x, z, t) =>
	0.21 * Math.sin(0.29 * z + t * 1.36 + 0.08 * x) + 0.11 * Math.cos(0.64 * z + 0.17 * x - t * 1.83);
const roadWidth = (z) => 14 + Math.max(z, 0) * 0.14;
const clamp = (x) => Math.min(1, Math.max(0, x));

const smooth = (x) => {
	const u = clamp(x);
	return u * u * (3 - 2 * u);
};
const wave = (x) => Math.sin(Math.PI * clamp(x));

// Vary only opacity along the beam; keep the stronger amber glow near the lantern.
const light = (alpha) => "rgba(255, 231, 188, " + alpha + ")";

// One instance owns its drawing surfaces, observers, and GPU resources.
export function mountBeacon(hero, canvas, lamp, hit, guide) {
	const reduce = matchMedia("(prefers-reduced-motion: reduce)");
	const opt = { alpha: true, antialias: true },
		context = canvas.getContext("webgl2", opt);
	let renderer, ctx;
	if (context) {
		renderer = new WebGLRenderer({ canvas, context, ...opt });
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = PCFShadowMap;
	} else {
		ctx = canvas.getContext("2d");
	}
	const scene = new Scene(),
		cam = new OrthographicCamera(-80, 80, 50, -50, 0.1, 450);
	const sun = new DirectionalLight(0xff_f3_d6, 2.1);
	sun.position.set(-55, 100, 65);
	sun.castShadow = true;
	Object.assign(sun.shadow.camera, {
		left: -105,
		right: 105,
		top: 105,
		bottom: -105,
		near: 1,
		far: 280,
	});
	sun.shadow.mapSize.set(1024, 1024);
	sun.shadow.normalBias = 0.065;
	sun.shadow.bias = -0.0002;
	const ambient = new HemisphereLight(0xff_fc_ea, 0xb2_db_cc, 2.05);
	scene.add(sun, ambient);
	let palette = {},
		heroSmall = 1;
	const worlds = {
		meadow: [{}, 0xff_f3_d6, 2.1, 2.05, 0xff_fc_ea],
		dusk: [
			{
				"#97dc63": "#347376",
				"#83cf50": "#246464",
				"#4bb45b": "#206660",
				"#70cc55": "#2b887b",
				"#9bd955": "#44a193",
				"#a6de63": "#43978b",
				"#77c953": "#327572",
				"#60b952": "#469077",
				"#8ed858": "#3f8c88",
				"#edc478": "#ac89a3",
				"#ffdf91": "#bc9e9d",
				"#e2b66d": "#8b7995",
				"#8bd5a3": "#4e6685",
				"#a3debb": "#485c78",
			},
			0xff_dd_bf,
			2.1,
			1.73,
			0xc6_dc_ff,
		],
	};
	const geo = new BoxGeometry(),
		mat = new MeshLambertMaterial(),
		flat = new MeshBasicMaterial(),
		dummy = new Object3D();
	let parts = [],
		models = [],
		seed = 42;
	function rnd() {
		seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
		return seed / 4_294_967_296;
	}
	function box(x, y, z, w, h, d, c, ry = 0) {
		parts.push({ x, y, z, w, h, d, c: palette[c] || c, ry });
	}
	function mesh(lit = true, cast = true) {
		const m = new InstancedMesh(geo, lit ? mat : flat, parts.length);
		parts.forEach(({ x, y, z, w, h, d, c, ry }, i) => {
			dummy.position.set(x, y, z);
			dummy.scale.set(w, h, d);
			dummy.rotation.y = ry;
			dummy.updateMatrix();
			m.setMatrixAt(i, dummy.matrix);
			m.setColorAt(i, new Color(c));
		});
		m.userData.blocks = parts;
		parts = [];
		m.castShadow = cast;
		m.receiveShadow = lit;
		scene.add(m);
		models.push(m);
		return m;
	}

	let W, H, X, small, toast, shadow, coins, bits, base, ratio;
	let objects = [];
	// Pointer coordinates in the camera plane and at the water surface.
	const pointer = { active: false, x: 0, y: 0, z: 0, press: false };
	const ray = new Vector3(),
		point = new Vector3();
	const gaze = { x: 0, y: 0, weight: 0 };
	let eyes = [];
	const feet = [];
	function track(event) {
		if (reduce.matches || !event.isPrimary || !onScreen || !toast) {
			return;
		}
		const rect = canvas.getBoundingClientRect();
		const nx = (2 * (event.clientX - rect.left)) / rect.width - 1;
		const ny = 1 - (2 * (event.clientY - rect.top)) / rect.height;
		pointer.active = true;
		pointer.x = (nx * W) / 2;
		pointer.y = (ny * H) / 2;
		pointer.press ||= event.type === "pointerdown";
		point.set(nx, ny, 0).unproject(cam);
		cam.getWorldDirection(ray);
		pointer.z = point.addScaledVector(ray, (-24.9 - point.y) / ray.y).z;
	}
	function release() {
		pointer.active = false;
		pointer.press = false;
	}
	function endTouch(event) {
		if (event.pointerType !== "mouse") {
			release();
		}
	}
	function look(dt, calm) {
		const active = pointer.active && !calm;
		const k = calm ? 1 : 1 - Math.exp(-dt * 10);
		point.set(X, toast.position.y + 15.8 * heroSmall, 4).project(cam);
		const x = active ? Math.tanh((pointer.x - X) / 24) : 0;
		const y = active ? Math.tanh(((point.y * H) / 2 - pointer.y) / 21) : 0;
		gaze.x += (x - gaze.x) * k;
		gaze.y += (y - gaze.y) * k;
		gaze.weight += (Number(active) - gaze.weight) * k;
		for (const eye of eyes) {
			const block = toast.userData.blocks[eye.index];
			block.x = eye.x + gaze.x * 0.64;
			block.y = eye.y - gaze.y * 0.56;
			dummy.position.set(block.x, block.y, block.z);
			dummy.scale.set(block.w, block.h, block.d);
			dummy.rotation.set(0, 0, 0);
			dummy.updateMatrix();
			toast.setMatrixAt(eye.index, dummy.matrix);
		}
		toast.instanceMatrix.needsUpdate = true;
	}
	const surface = (x, z) => x < shore(z);
	// World coordinates in the same orthographic camera as the shore, lamp and toast.
	const towerX = () => W * (small ? -0.244 : 0.026);
	const shore = (z) => -W * (small ? 0.27 : 0.014) - Math.cos(z * 0.1) * 3;

	let waterEdge;
	// A short, bounded trail of moving wave fronts. Each crest displaces both
	// the reflected light and any hull it passes under.
	const waves = [];
	function splash(x, z, time, strength) {
		if (waves.length === 8) {
			waves.shift();
		}
		waves.push({ x, z, start: time, strength, radius: 0, amplitude: strength });
	}
	function displacement(x, z) {
		let sum = 0;
		for (const w of waves) {
			const dx = x - w.x,
				dz = z - w.z;
			if (Math.abs(dx) > w.radius + 3 || Math.abs(dz) > w.radius + 3) {
				continue;
			}
			const d = Math.hypot(dx, dz) - w.radius;
			if (Math.abs(d) < 3) {
				sum += w.amplitude * Math.cos(d * 1.4) * (1 - Math.abs(d) / 3);
			}
		}
		return Math.max(-0.5, Math.min(1, sum));
	}
	function ripples(night) {
		waves.length = 0;
		const segments = 24;
		const tint = night ? "#a2d8f2" : "#f0ffff";
		for (let i = 0; i < 8 * segments; i++) {
			box(0, 0, 0, 1, 0.09, 1, tint);
		}
		const rings = mesh(false, false);
		rings.name = "pointer-waves";
		rings.frustumCulled = false;
		rings.count = 0;
		let previous;
		objects.push((time) => {
			if (reduce.matches) {
				waves.length = 0;
				previous = undefined;
			}
			const { x, z, active, press } = pointer;
			if (active && surface(x, z) && z >= -25 && z <= waterEdge) {
				if (
					press ||
					!previous ||
					(time - previous.start > 0.095 && Math.hypot(previous.x - x, previous.z - z) > 2.6)
				) {
					splash(x, z, time, press ? 1.1 : 0.62);
					previous = waves.at(-1);
				}
			} else {
				previous = undefined;
			}
			while (waves.length && time - waves[0].start >= 1.15) {
				waves.shift();
			}
			rings.count = 0;
			for (const w of waves) {
				const progress = (time - w.start) / 1.15;
				w.radius = 1 + progress * (small ? 13 : 19);
				w.amplitude = w.strength * (1 - progress) ** 2;
				const size = Math.sqrt(w.amplitude);
				for (let i = 0; i < segments; i++) {
					const angle = (i * 2 * Math.PI) / segments;
					const px = w.x + Math.cos(angle) * w.radius,
						pz = w.z + Math.sin(angle) * w.radius;
					if (px > shore(pz) - 0.7 || pz < -25 || pz > waterEdge) {
						continue;
					}
					const index = rings.count++;
					const block = rings.userData.blocks[index];
					block.x = px;
					block.y = -24.56 + w.amplitude * 0.3;
					block.z = pz;
					block.w = size * (0.45 + Math.abs(Math.sin(angle)) * w.radius * 0.23);
					block.d = size * (0.5 + Math.abs(Math.cos(angle)) * w.radius * 0.13);
					dummy.position.set(px, block.y, pz);
					dummy.rotation.set(0, 0, 0);
					dummy.scale.set(block.w, block.h, block.d);
					dummy.updateMatrix();
					rings.setMatrixAt(index, dummy.matrix);
				}
			}
			if (rings.count) {
				rings.instanceMatrix.needsUpdate = true;
			}
		});
	}
	function sea(night) {
		// Depth of the visible waterline, before the path continues into the next section.
		const visible = canvas.parentElement.clientHeight / canvas.clientHeight;
		waterEdge = ((visible - 0.5) * H - 0.94 * (base + 24.9)) / 0.342;
		const width = W * 0.63;
		const tones = night
			? ["#163d62", "#18476e", "#1e5075", "#225980"]
			: ["#35acd1", "#38b8d9", "#4cc5dd", "#58cde0"];
		const seaRows = [],
			glints = [],
			foam = [];
		for (let z = -25; z < 59; z += 2) {
			box(shore(z) - width / 2, -25.76, z, width + 2, 0.45, 2.1, "#ffe1a0");
		}
		mesh(true, false);
		for (let z = -25; z < 59; z += 2) {
			seaRows.push(parts.length);
			box(shore(z) - width / 2, -25.54, z, width, 1.2, 2.05, tones[0]);
		}
		// Share one instanced draw call for ripples. Change the length and angle of the highlights rather than flashing them on and off.
		for (let z = -25; z < 58; z += 2) {
			const border = shore(z);
			for (let j = 0; j < Math.ceil(width * 0.085); j++) {
				const x = border - 3 - rnd() * (width - 3),
					level = rnd();
				glints.push({
					index: parts.length,
					x,
					z: z + 1.8 * rnd() - 0.9,
					length: 0.65 + 3.8 * rnd(),
					phase: rnd() * 6.28,
					level,
				});
				box(x, -24.65, z, 1, 0.07, 0.48, night ? "#6aa7bf" : "#daffff");
			}
			foam.push({ index: parts.length, z, phase: z * 0.39 });
			box(border, -24.92, z, 0.8, 0.13, 1.93, night ? "#7cb4ca" : "#effff9");
		}
		const ocean = mesh(false, false);
		ocean.frustumCulled = false;
		const blocks = ocean.userData.blocks;
		ripples(night);
		const shades = tones.map((c) => new Color(c));
		const baseColor = new Color(night ? "#28638f" : "#55c6dd"),
			bright = new Color(night ? "#92d5f5" : "#f9ffff"),
			glow = new Color("#ffe2a3");
		const color = new Color();
		function update(index, c) {
			const q = blocks[index];
			dummy.position.set(q.x, q.y, q.z);
			dummy.scale.set(q.w, q.h, q.d);
			dummy.rotation.set(0, 0, 0);
			dummy.updateMatrix();
			ocean.setMatrixAt(index, dummy.matrix);
			ocean.setColorAt(index, c);
			if (!renderer) {
				q.c = "#" + c.getHexString();
			}
		}
		objects.push((time) => {
			const aim = beamTarget(time),
				reflect = night;
			for (const i of seaRows) {
				const r = blocks[i],
					crest = 0.5 + 0.5 * Math.sin(r.z * 0.36 + time * 1.33);
				r.x = shore(r.z) - width / 2 + 0.35 * Math.sin(time * 1.18 + r.z * 0.18);
				r.y = -25.56 + 0.1 * crest;
				const p =
					(0.5 + 0.5 * Math.sin(r.z * 0.36 + time * 1.33)) * 0.68 +
					(0.5 + 0.5 * Math.cos(r.z * 0.65 - time * 0.87)) * 0.32;
				const f = p * 2.99,
					k = Math.floor(f);
				update(i, color.copy(shades[k]).lerp(shades[k + 1], f - k));
			}
			for (const g of glints) {
				const r = blocks[g.index],
					cycle = time * (1.34 + 0.47 * g.level) + g.phase;
				r.x = g.x + 1.3 * Math.sin(cycle * 0.65) + 0.66 * Math.cos(time + g.z * 0.65);
				r.z = g.z + 0.59 * Math.sin(cycle);
				const shimmer = 0.5 + 0.5 * Math.sin(cycle + 0.35 * g.z),
					lit = reflect
						? Math.exp(-(((r.x - aim.x) / (W * 0.11)) ** 2 + ((r.z - aim.z) / 12) ** 2))
						: 0;
				const swell = displacement(r.x, r.z);
				r.y = -24.72 + 0.05 * shimmer + 0.54 * swell;
				r.w = g.length * (0.31 + 0.69 * shimmer + 0.34 * lit + 0.26 * swell);
				r.d = 0.27 + 0.32 * shimmer;
				update(
					g.index,
					color
						.copy(baseColor)
						.lerp(bright, (0.12 + 0.88 * shimmer) * (0.15 + g.level * 0.8))
						.lerp(glow, lit * (0.08 + 0.24 * shimmer)),
				);
			}
			for (const f of foam) {
				const r = blocks[f.index],
					a = 0.5 + 0.5 * Math.sin(time * 1.6 + f.phase);
				r.x = shore(f.z) - 0.3 + 0.34 * Math.sin(time * 1.18 + f.z * 0.18);
				r.w = 0.12 + 0.82 * a;
				r.y = -24.78;
				update(f.index, color.copy(bright).lerp(baseColor, 0.75 * (1 - a)));
			}
			ocean.instanceMatrix.needsUpdate = true;
			ocean.instanceColor.needsUpdate = true;
		});
		for (let j = 0; j < 2; j++) {
			sailboat(j, night);
		}
	}
	function sailboat(j, night) {
		const s = (small ? 0.69 : 1) * (j ? 0.68 : 0.96),
			side = j ? -1 : 1;
		const x = W * (small ? (j ? -0.441 : -0.367) : j ? -0.392 : -0.226);
		const margin = small ? 19 : 25;
		const z = j ? (small ? -10 : 5) : Math.min(small ? 15 : 32, waterEdge - margin);
		const coral = j ? "#dd6041" : "#ed5232",
			navy = "#224156",
			white = "#fff6db";
		const b = (u, y, w, h, d, c, depth = 0) => box(u * side, y, depth, w, h, d, c);
		b(0, 0.5, 6.7, 1.05, 3, navy);
		b(0, 1.5, 8.2, 1.35, 3.65, coral);
		b(0, 2.36, 9.5, 0.58, 3.75, white);
		b(-0.6, 7.2, 0.35, 10.5, 0.35, "#734129");
		for (let k = 0; k < 5; k++) {
			b(0.23 + k * 0.45, 10.48 - 1.55 * k, 1.16 + k * 0.9, 1.57, 0.32, white);
		}
		for (let k = 0; k < 3; k++) {
			b(-1.41 - k * 0.44, 7.15 - 1.5 * k, 0.89 + k * 0.84, 1.55, 0.35, j ? "#ffd15f" : "#ffcf88");
		}
		b(-1.9, 12.07, 2.54, 1.05, 0.34, coral);
		b(-3.24, 11.76, 0.8, 0.59, 0.35, coral);
		const boat = mesh(true, false);
		boat.scale.setScalar(s);
		boat.name = "sailboat";
		const wakeColor = night ? "#88c4e0" : "#e1fffc";
		for (let k = 0; k < 5; k++) {
			box(0, 0, 0, 1.3, 0.12, 0.48, wakeColor);
		}
		const boatWake = mesh(false, false);
		boatWake.frustumCulled = false;
		let offset = 0,
			velocity = 0;
		objects.push((time, dt) => {
			const drift = Math.sin(0.21 * time + j * 3.1);
			const anchor = x + drift * Math.min(small ? 2.1 : W * 0.064, 12);
			const v = z + Math.cos(time * 0.36 + j * 3.1) * 1.65;
			// Use the projected sail, not just the waterline, as the contact area.
			point.set(anchor, -24.77 + 5 * s, v).project(cam);
			const dx = (anchor - pointer.x) / s;
			const dy = ((point.y * H) / 2 - pointer.y) / s;
			const pressure = pointer.active ? 1 - smooth(Math.hypot(dx / 11, dy / 13)) : 0;
			const push = Math.tanh(dx * 0.55) * pressure;
			if (reduce.matches) {
				offset = 0;
				velocity = 0;
			} else {
				if (pointer.press && pressure > 0.1) {
					velocity += (Math.abs(push) > 0.1 ? push : side * pressure) * 28;
					splash(anchor + offset, v, time, 0.92);
				}
				// The hull springs back to its moving course after the pointer passes.
				velocity += ((push * 7 * s - offset) * 32 - 6 * velocity) * dt;
				offset += velocity * dt;
			}
			const u = Math.max(-W / 2 + 5 * s, Math.min(shore(v) - 6 * s, anchor + offset));
			const swell = displacement(u, v);
			const roll = Math.max(-0.23, Math.min(0.23, velocity * 0.011 + offset * 0.015));
			boat.position.set(u, -24.77 + waveHeight(u, v, time) + swell * 0.83, v);
			boat.rotation.set(
				0.032 * Math.cos(time * 1.5 + j),
				0.07 * Math.sin(time * 0.57 + j),
				0.052 * Math.sin(time * 1.82 + 2 * j) +
					0.023 * Math.sin(0.58 * time) -
					roll +
					0.1 * swell * side,
			);
			for (let k = 0; k < 5; k++) {
				const a = (time * 0.53 + k * 0.2) % 1,
					ripple = boatWake.userData.blocks[k];
				ripple.x = u - side * (2.3 + 8 * a) * s;
				ripple.y = -24.48;
				ripple.z = v + (0.8 + Math.sin(6 * k) * 2 + a) * s;
				ripple.w =
					0.06 + Math.sin(Math.PI * a) * (2.6 + Math.min(2, Math.abs(velocity) * 0.09)) * s;
				dummy.position.set(ripple.x, ripple.y, ripple.z);
				dummy.rotation.set(0, 0, 0);
				dummy.scale.set(ripple.w, ripple.h, ripple.d);
				dummy.updateMatrix();
				boatWake.setMatrixAt(k, dummy.matrix);
			}
			boatWake.instanceMatrix.needsUpdate = true;
		});
	}
	// A tapered stone tower on a low outcrop. Use the same origin for the lantern and its light.
	function lighthouse(add, night) {
		const x = towerX(),
			z = -6,
			s = small ? 0.58 : 0.62,
			b = add(x, z, s);
		const stone = night ? "#48575c" : "#8c8a76",
			ivory = night ? "#bbb8a7" : "#fff0d0";
		const slate = night ? "#273e49" : "#36575e",
			copper = night ? "#a65338" : "#d56b43";
		const glass = night ? "#ffcc76" : "#9fcaca";
		for (const [u, v, w, h, d] of [
			[-6, 1, 8, 2, 7],
			[-3, 0, 6, 4, 9],
			[2, 1, 9, 2.4, 9],
			[7, 2, 6, 2, 5],
			[0, 5, 10, 1.2, 4],
		]) {
			b(u, h / 2, v, w, h, d, stone);
			b(u, h + 0.22, v, w * 0.82, 0.46, d * 0.88, night ? "#587c71" : "#9cbd79");
		}
		b(0, 3, 0, 10, 2.3, 9, slate);
		for (let i = 0; i < 4; i++) {
			b(0, 6 + 4 * i, 0, 8.7 - i * 0.86, 4, 8.7 - i * 0.86, ivory);
		}
		b(0, 15.6, 0, 7.24, 2.5, 7.24, copper);
		b(0, 21, 0, 6.1, 2, 6.1, ivory);
		b(0.2, 6, 4.4, 2.25, 4.1, 0.38, slate);
		b(0.2, 7.3, 4.63, 1, 0.65, 0.15, night ? "#f4bd6d" : "#9cc9cb");
		b(0, 11.7, 3.98, 1.2, 1.84, 0.46, night ? "#ffc473" : slate);
		b(0, 18.8, 3.15, 1.18, 1.86, 0.46, slate);
		b(0, 22, 0, 7.5, 1.12, 7.5, slate);
		b(0, 22.92, 0, 10.6, 0.84, 10.6, slate);
		b(0, 26, 0, 5.45, 5.34, 5.45, glass);
		for (const a of [-1, 1]) {
			b(2.9 * a, 26, 2.82, 0.52, 5.45, 0.56, slate);
			b(2.9 * a, 26, -2.82, 0.52, 5.45, 0.56, slate);
			b(a * 4.75, 24.35, 0, 0.36, 2.6, 0.36, slate);
			for (const tip of [-4.8, 4.8]) {
				b(a * 4.75, 24.35, tip, 0.4, 2.6, 0.4, slate);
			}
			b(4.75 * a, 25.65, 0, 0.42, 0.42, 9.8, slate);
			b(0, 25.65, 4.8 * a, 9.8, 0.42, 0.42, slate);
		}
		b(0, 29, 0, 8.8, 1.03, 8.8, slate);
		b(0, 30, 0, 7, 1.1, 7, copper);
		b(0, 31.05, 0, 5, 1, 5, copper);
		b(0, 32, 0, 3, 0.9, 3, copper);
		b(0, 33.65, 0, 0.62, 2.5, 0.62, slate);
		b(0, 34.98, 0, 1.1, 0.9, 1.1, "#d09a55");
		if (night) {
			illuminate(x, z, s);
		}
	}
	function beamTarget(time) {
		const f = 0.5 + 0.5 * Math.cos(time * 0.39 + 2.08);
		return {
			x: W * (small ? -0.43 + 0.079 * f : -0.388 + 0.226 * f),
			z: (small ? -6 : 7) + (Math.min(29, waterEdge - 5) - (small ? -6 : 7)) * f,
		};
	}
	function illuminate(towerLeft, towerDepth, s) {
		lamp.hidden = false;
		const g = lamp.getContext("2d");
		lamp.width = canvas.width;
		lamp.height = canvas.height;
		const screen = (x, y, z) => {
			const v = new Vector3(x, y, z).project(cam);
			return [((v.x + 1) * lamp.width) / 2, ((1 - v.y) * lamp.height) / 2];
		};
		const [u, v] = screen(towerLeft, -26 + 26.5 * s, towerDepth + 2.9 * s),
			unit = (lamp.height / H) * s;

		function halo(x, y, r, alpha) {
			const fill = g.createRadialGradient(x, y, 0, x, y, r);
			fill.addColorStop(0, "rgba(255,230,172," + alpha + ")");
			fill.addColorStop(0.4, "rgba(255,200,120," + alpha * 0.48 + ")");
			fill.addColorStop(1, "rgba(255,191,107,0)");
			g.fillStyle = fill;
			g.fillRect(x - r, y - r, 2 * r, 2 * r);
		}
		objects.push((time) => {
			g.clearRect(0, 0, lamp.width, lamp.height);
			const target = beamTarget(time);
			const [a, b] = screen(target.x, -24.9, target.z);
			const d = Math.hypot(a - u, b - v);
			g.save();
			g.translate(u, v);
			g.rotate(Math.atan2(b - v, a - u));
			const fade = g.createLinearGradient(0, 0, d, 0);
			fade.addColorStop(0, light(0.25));
			fade.addColorStop(0.35, light(0.12));
			fade.addColorStop(1, light(0));
			g.fillStyle = fade;
			g.fillRect(0, -d / 5, d, (2 * d) / 5);
			// Feather the sweep once instead of stacking translucent triangles.
			const cone = g.createConicGradient(-Math.PI, -unit * 8, 0);
			cone.addColorStop(0.476, "transparent");
			cone.addColorStop(0.5, "white");
			cone.addColorStop(0.524, "transparent");
			g.globalCompositeOperation = "destination-in";
			g.fillStyle = cone;
			g.fillRect(0, -d / 5, d, (2 * d) / 5);
			g.restore();
			g.save();
			g.translate(a, b);
			g.scale(1, 0.24);
			halo(0, 0, unit * 12, 0.065);
			g.restore();
			halo(u, v, unit * 9, 0.28);
			halo(u, v, unit * 5, 0.6);
			g.fillStyle = "#ffe1a5";
			g.fillRect(u - 2.32 * unit, v - 1.73 * unit, 4.64 * unit, 3.38 * unit);
			g.fillStyle = "#fff5ce";
			g.fillRect(u - unit, v - 1.5 * unit, 2 * unit, 2.83 * unit);
		});
	}

	/*landmarks*/
	const greens = ["#77c953", "#8ed858", "#60b952", "#a6de63"];
	function tree(x, z, s) {
		if (surface(x, z) || Math.abs(x - towerX()) < 10) {
			return;
		}
		const b = (a, y, f, w, h, d, c) =>
			box(x + a * s, -26 + y * s, z + f * s, w * s, h * s, d * s, c, -0.16);
		b(0, 5, 0, 3, 11, 3, "#995b37");
		b(-0.5, 3, 1.5, 1.4, 6, 0.3, "#c78246");
		b(0, 12, 0, 13, 8, 11, "#359e65");
		b(0, 14, 0, 16, 7, 9, "#4bb45b");
		b(-1, 18, 0, 12, 6, 10, "#70cc55");
		b(-2, 22, 0, 7, 3, 6, "#9bd955");
		b(-5, 15, 5, 5, 5, 4, "#83d558");
		b(4, 12, 5, 5, 5, 4, "#45a954");
		b(2, 19, 5, 4, 3, 2, "#96d954");
	}
	const roadX = (z) => X + Math.sin(z * 0.053) * 11 - z * 0.29;

	function onPath(x, z) {
		return Math.abs(x - roadX(z)) < 11 + z * 0.08;
	}

	function road() {
		for (let z = -25; z < 95; z += 3) {
			const x = roadX(z);
			box(x, -25.89, z, roadWidth(z), 0.3, 3.1, "#edc478");
			for (let i = 0; i < 3; i++) {
				box(
					x + (rnd() - 0.5) * 12,
					-25.68,
					z + rnd() * 2,
					1 + rnd() * 3,
					0.15,
					0.7 + rnd(),
					rnd() > 0.5 ? "#ffdf91" : "#e2b66d",
				);
			}
		}
	}
	function build() {
		models.forEach((m) => {
			scene.remove(m);
			m.dispose();
		});
		models = [];
		objects = [];
		seed = 3163;
		const width = canvas.clientWidth,
			height = canvas.clientHeight;
		small = innerWidth <= 800;
		if (!height || !width) {
			return;
		}
		const pocket = small;
		H = pocket ? 89 : 100;
		W = (width / height) * H;
		const mScale = Math.min(1, W / (pocket ? 51 : 94));
		// Keep the toast clear of the lighthouse on tall, narrow screens.
		X = pocket ? 0 : Math.max(W * 0.2, 24 * mScale);
		hit.style.left = 50 + (X / W) * 100 + "%";
		hit.style.top = height * (pocket ? 0.615 : 0.59) + "px";
		hit.style.width = height * 0.35 * mScale + "px";
		hit.style.height = height * 0.32 * mScale + "px";
		ratio = Math.min(devicePixelRatio || 1, 1.5);
		const night = document.documentElement.classList.contains("dark");
		const world = night ? worlds.dusk : worlds.meadow;
		palette = night
			? {
					...world[0],
					"#fffef0": "#354863",
					"#4dc4e7": "#21527e",
					"#5dcced": "#276f98",
					"#98eff9": "#6daac2",
					"#ffe1a0": "#b09784",
					"#edd38c": "#bb9a70",
					"#ffedab": "#bbaa80",
					"#359e65": "#14535f",
					"#83d558": "#3c8773",
					"#45a954": "#1c7466",
					"#96d954": "#65af88",
					"#a3debb": "#364564",
					"#8bd5a3": "#324665",
					"#4da94d": "#32846c",
					"#ac89a3": "#947b64",
					"#edc478": "#b78d63",
					"#c79b59": "#715443",
					"#ffdf91": "#d8b273",
					"#e2b66d": "#946f5a",
					"#ffa697": "#b56c93",
					"#ffcb7e": "#da987c",
					"#ffec8b": "#dec381",
					"#91dfab": "#7eba9a",
					"#8edafa": "#6fa7d0",
					"#c1b1f2": "#8a82bc",
				}
			: world[0];
		base = pocket ? 2 : 0;
		sun.color.set(world[1]);
		sun.intensity = world[2];
		ambient.intensity = world[3];
		ambient.color.set(world[4]);
		heroSmall = mScale;
		if (renderer) {
			renderer.setPixelRatio(ratio);
			renderer.setSize(width, height, false);
		} else {
			canvas.width = width * ratio;
			canvas.height = height * ratio;
		}
		Object.assign(cam, { left: -W / 2, right: W / 2, top: H / 2, bottom: -H / 2 });
		cam.position.set(0, base + 80, 220);
		cam.lookAt(0, base, 0);
		cam.updateProjectionMatrix();
		cam.updateMatrixWorld();
		for (let i = 0; i < 2; i++) {
			for (let x = -W / 2 - 8; x < W / 2 + 10; x += 7) {
				const y = -37 + i * 5 + rnd() * 5 + Math.sin(x * 0.12) * 2;
				box(x, y - 12, -56 + i * 17, 7.1, 24, 14, i ? "#8bd5a3" : "#a3debb");
			}
		}
		mesh(false, false);
		box(0, -33, -3, W + 40, 14, 53, "#97dc63");
		box(0, -34, 56, W + 40, 16, 70, "#83cf50");
		road();
		for (let i = 0; i < W * 3; i++) {
			const x = (rnd() - 0.5) * (W + 12),
				z = rnd() * 104 - 24;
			if (surface(x, z) || onPath(x, z)) {
				continue;
			}
			box(x, -25.91, z, 1 + rnd() * 4, 0.2, 1 + rnd() * 2, greens[i % 4]);
			if (i % 3 === 0) {
				box(x, -25.35, z, 0.48, 1.4, 0.45, "#4da94d");
			}
		}
		mesh(true, false);
		for (let i = 0; i < 14; i++) {
			const x = (rnd() - 0.5) * W;
			if (Math.abs(x - X) > 17) {
				tree(x, -23 + rnd() * 7, (0.24 + rnd() * 0.31) * (!pocket && x * X < 0 ? 0.65 : 1));
			}
		}
		tree(-W * 0.51, 13, pocket ? 0.92 : 0.79);
		tree(W * 0.485, 9, pocket ? 0.94 : 1.31);
		tree(W * 0.4, -12, 0.61);
		tree(-W * 0.34, -5, pocket ? 0.62 : 0.34);
		for (let i = 0; i < 85; i++) {
			const x = (rnd() - 0.5) * W,
				z = rnd() * 87 - 8;
			if (surface(x, z) || (Math.abs(x - towerX()) < 8 && z < 14) || onPath(x, z)) {
				continue;
			}

			const s = 0.55 + rnd() * 0.75,
				c = ["#fffde4", "#fffde4", "#ff876f", "#ffcf37"][i % 4];
			box(x, -26 + s, z, 0.4, 2.4 * s, 0.4, "#358c4a");
			box(x, -26 + 2.4 * s, z, 2 * s, 0.75 * s, 0.7 * s, c);
			box(x, -26 + 2.4 * s, z, 0.8 * s, 2 * s, 0.7 * s, c);
			box(x, -26 + 2.4 * s, z + 0.45 * s, 0.7 * s, 0.7 * s, 0.4 * s, "#f6ad32");
		}
		mesh();

		lamp.hidden = true;
		const add =
			(x, z, s) =>
			(a, b, c, w, h, d, color, ry = 0) =>
				box(x + a * s, -26 + b * s, z + c * s, w * s, h * s, d * s, color, ry);
		lighthouse(add, night);
		mesh();
		sea(night);
		for (let i = 0; i < 5; i++) {
			box(0, 0, i * 1.25 - 2.5, 16 - Math.abs(i - 2) * 2, 0.12, 1.3, "#c79b59");
		}
		shadow = mesh(false, false);
		shadow.position.set(X, -25.44, 0);
		const dark = "#673b28",
			crust = "#b95b28",
			gold = "#f39b40",
			bread = "#ffdf93";
		feet.length = 0;
		for (const a of [-1, 1]) {
			feet.push(parts.length + 1);
			box(a * 4.3, 1.4, 0, 2, 3, 2, dark);
			box(a * 4.8, 0.5, 0.7, 3.8, 1.3, 3.6, "#834027");
			// Recess the arms: their front faces must not coincide with either glove.
			box(a * 8.63, 7, 0, 2.14, 1.5, 1.36, dark);
			box(a * 10.15, 7.85, 0.13, 1.94, 2.45, 2.14, "#ffb554");
		}
		function loaf(z, d, c, k) {
			// Adjacent steps share edges rather than overlapping the visible face.
			let bottom = 2.5 + k / 2;
			for (const [top, loafWidth] of [
				[13.1 + k * 0.2, 16],
				[18.1 - k * 0.2, 19],
				[19.2 - k * 0.2, 16],
				[19.9 - k * 0.3, 11],
			]) {
				box(0, (bottom + top) / 2, z, loafWidth - k, top - bottom, d, c);
				bottom = top;
			}
		}
		loaf(0, 5, crust, 0);
		loaf(2.55, 0.55, gold, 0.65);
		loaf(2.93, 0.38, bread, 2.7);
		box(-3.3, 17.6, 3.2, 5, 0.8, 0.3, "#fff0b8");
		eyes = [];
		for (const a of [-1, 1]) {
			eyes.push(
				{ index: parts.length, x: a * 3.9, y: 11.1 },
				{ index: parts.length + 1, x: a * 3.9 - 0.28, y: 11.9 },
			);
			box(a * 3.9, 11.1, 3.35, 1.6, 3, 0.65, "#482b23");
			box(a * 3.9 - 0.28, 11.9, 3.72, 0.59, 0.73, 0.15, "#fffbe3");
			box(a * 5.1, 8.8, 3.3, 2.2, 1, 0.35, "#f58b67");
			box(a * 1.45, 9.2375, 3.35, 0.7, 0.925, 0.5, dark);
		}
		box(0, 8.4, 3.35, 2.9, 0.75, 0.5, dark);
		for (const [x, y] of [
			[-5, 14],
			[3, 15],
			[5, 14.5],
			[-4, 5.5],
			[4, 6],
		]) {
			box(x, y, 3.18, 0.65, 0.65, 0.2, "#efbb65");
		}
		toast = mesh();
		toast.receiveShadow = false;
		toast.position.set(X, -24, 0);
		coins = [];
		for (let i = -1; i <= 1; i++) {
			for (const [w, h] of [
				[10, 6],
				[8, 8],
				[6, 10],
			]) {
				box(0, 0, 0, w, h, 2.3, "#e88b28");
			}
			for (const face of [-1, 1]) {
				for (const [w, h] of [
					[9, 5.5],
					[7.5, 7.5],
					[5.5, 9],
				]) {
					box(0, 0, face * 1.24, w, h, 0.45, "#ffda41");
				}
				box(-face, 3.8, face * 1.55, 3, 0.55, 0.22, "#fff1a1");
				for (let j = -2; j <= 2; j++) {
					box(
						face * (-0.65 - Math.abs(j) * 0.85),
						j * 0.82,
						face * 1.66,
						1.12,
						1.08,
						0.45,
						"#995326",
					);
				}
				box(face * 1.75, -1.7, face * 1.66, 2.7, 0.92, 0.45, "#995326");
			}
			const m = mesh(true, false);
			m.position.set(X + i * 17 * mScale, i ? 13 : 25, i ? -6 : 0);
			coins.push(m);
		}
		bits = [];
		for (let i = 0; i < 16; i++) {
			box(0, 0, 0, 1.2, 1.2, 1.2, ["#ffca27", "#fff7b4", "#ff8951", "#fffef0"][i % 4]);
			bits.push(mesh(false, false));
		}
	}
	function fallback() {
		const scale = canvas.height / H,
			p = new Vector3();
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		scene.updateMatrixWorld();
		for (const m of models) {
			if (!m.visible) {
				continue;
			}
			for (let i = 0; i < m.count; i++) {
				const b = m.userData.blocks[i];
				p.set(b.x, b.y, b.z).applyMatrix4(m.matrixWorld).project(cam);
				const w = b.w * m.scale.x * scale,
					h = b.h * m.scale.y * scale * 0.94,
					d = b.d * m.scale.z * scale * 0.34;
				const x = ((p.x + 1) * canvas.width) / 2 - w / 2,
					y = ((1 - p.y) * canvas.height) / 2 - (h + d) / 2;
				ctx.fillStyle = b.c;
				ctx.fillRect(x, y, w, h + d);
				ctx.fillStyle = "#ffffff25";
				ctx.fillRect(x, y, w, d);
			}
		}
	}
	let t = 0,
		elapsed = 10,
		jumpStart = -10_000,
		last = performance.now(),
		onScreen = true,
		raf = 0;
	// Use the same scroll coordinate in both directions. The first half walks
	// along the 3D road, the second continues from the projected feet of the loaf.
	let crossing = 0;
	let dockScale = 1;
	const roadEnd = () => Math.max(0, waterEdge - 12);
	function followScroll() {
		if (!toast) {
			return;
		}
		const bounds = hero.getBoundingClientRect();
		const progress = clamp((-bounds.top / bounds.height - 0.06) / 0.64);
		const position = reduce.matches ? Number(progress >= 0.5) : progress;
		const previous = crossing;
		crossing = clamp(position * 2);
		if (toast && previous !== crossing) {
			for (const index of feet) {
				const foot = toast.userData.blocks[index];
				const stride = Math.sin(crossing * Math.PI * 6) * Math.sign(foot.x);
				foot.y = 0.5 + 1.1 * Math.max(0, stride);
				foot.z = 0.7 + stride * 1.4;
				dummy.position.set(foot.x, foot.y, foot.z);
				dummy.rotation.set(0, 0, 0);
				dummy.scale.set(foot.w, foot.h, foot.d);
				dummy.updateMatrix();
				toast.setMatrixAt(index, dummy.matrix);
			}
			toast.instanceMatrix.needsUpdate = true;
		}

		const away = position >= 0.5;
		const walking = away && position < 1;
		if (position > 0 && position < 1) {
			const dock = guide.getBoundingClientRect();
			const frameRect = canvas.getBoundingClientRect();
			// Match the sprite's visible height (41 of 60 units) at the handoff.
			dockScale = clamp((dock.height * (41 / 60) * H) / (frameRect.height * 1.43 * heroSmall * 20));
			if (walking) {
				const step = (position - 0.5) * 2;
				const depth = roadEnd();
				point.set(roadX(depth), -24.7, depth).project(cam);
				const x = frameRect.left + ((point.x + 1) * frameRect.width) / 2;
				const y = frameRect.top + ((1 - point.y) * frameRect.height) / 2;
				const dx = x - (dock.left + dock.width / 2);
				const dy = y - (dock.top + (dock.height * 55) / 60);
				// Cross the narrow gap between the title and link before moving left on mobile.
				const px = dx * (1 - smooth(small ? (step - 0.6) / 0.4 : step));
				const stride = Math.sin(step * Math.PI * 4);
				const py = dy * (1 - smooth(step)) - Math.abs(stride) * 4;
				guide.style.setProperty("--step", `translate(${px}px,${py}px) rotate(${5 * stride}deg)`);
			}
		}
		if (!walking) {
			guide.style.removeProperty("--step");
		}
		hero.toggleAttribute("data-away", away);
		hero.toggleAttribute("data-walking", walking);
		hit.disabled = position > 0;
		continueTrip(position === 1);
	}

	function jump() {
		if (reduce.matches || elapsed < land || !onScreen) {
			return;
		}
		jumpStart = performance.now();
		elapsed = 0;
		wake();
	}
	const input = new AbortController();
	const continueTrip = mountTrip(guide, reduce, input.signal);
	const passive = { passive: true, signal: input.signal };
	window.addEventListener("pointermove", track, passive);
	window.addEventListener("pointerdown", track, passive);
	window.addEventListener("pointerup", endTouch, passive);
	window.addEventListener("pointercancel", release, passive);
	window.addEventListener("blur", release, passive);
	window.addEventListener(
		"scroll",
		() => {
			release();
			followScroll();
			if (reduce.matches) {
				wake();
			}
		},
		passive,
	);
	document.documentElement.addEventListener("pointerleave", release, passive);
	hit.addEventListener("click", jump);
	function wake() {
		if (!raf && toast && onScreen && !document.hidden) {
			raf = requestAnimationFrame(frame);
		}
	}
	const observer = new IntersectionObserver(([entry]) => {
		onScreen = entry.isIntersecting;
		wake();
	});
	observer.observe(canvas);
	document.addEventListener("visibilitychange", wake);
	function motionChanged() {
		followScroll();
		release();
		jumpStart = -10_000;
		elapsed = 10;
		wake();
	}
	reduce.addEventListener("change", motionChanged);

	// The character squats before takeoff. Walking and jumping share the same pose.
	const launch = 0.12,
		air = 0.72,
		land = launch + air,
		contact = launch + air * 0.27;
	function frame(now) {
		const delta = Math.max(0, (now - last) / 1000);
		const dt = Math.min(0.045, delta);
		last = now;
		const calm = reduce.matches;
		if (!calm) {
			t += dt;
		}
		// Only the physics integrator needs a capped step. A missed frame must not lengthen the jump.
		const age = calm ? 10 : Math.max(0, (now - jumpStart) / 1000);
		elapsed = age;
		const prep = wave(age / launch),
			u = clamp((age - launch) / air),
			arc = 4 * u * (1 - u);
		const ground = age - land,
			compress = wave(ground / 0.145),
			settle = wave((ground - 0.145) / 0.165);
		const idle = Math.sin(t * 2.2) * 0.012;
		const stretch =
			idle - 0.103 * prep + 0.058 * wave(u / 0.32) - 0.095 * compress + 0.024 * settle;
		const lift = (18.35 + (1 - heroSmall) * 38) * arc;
		const lean = -0.094 * wave(u) + 0.044 * compress - 0.014 * settle;
		const travel = smooth(crossing);
		const step = Math.sin(crossing * Math.PI * 6);
		const depth = travel * roadEnd();
		const pathX = roadX(depth);
		toast.visible = shadow.visible = crossing < 1;
		toast.position.set(pathX, -24.7 + lift * (1 - travel) + Math.abs(step) * 1.35, depth);
		shadow.position.set(pathX, -25.44, depth);
		look(dt, calm);
		toast.rotation.set(
			-0.065 + 0.06 * arc + gaze.y * 0.19,
			(-0.25 + Math.sin(t * 0.95) * 0.085) * (1 - gaze.weight) + gaze.x * 0.48 + 0.13 * arc,
			0.024 + Math.sin(t * 2) * 0.022 + lean + step * 0.095,
		);
		toast.scale
			.set(1 - 0.64 * stretch, 1 + stretch, 1 - 0.55 * stretch)
			.multiplyScalar(1.43 * heroSmall * (1 - (1 - dockScale) * travel));
		shadow.scale
			.set(1 - 0.35 * arc + 0.08 * compress, 1, 1 - 0.25 * arc)
			.multiplyScalar(1 - travel);
		coins.forEach((m, i) => {
			const mid = i === 1;
			// Displace the already visible token, then ease back to its moving rest position.
			const a = age - contact - (mid ? 0 : 0.085);
			const recoil =
				wave(a / 0.55) - 0.15 * wave((a - 0.55) / 0.19) + 0.035 * wave((a - 0.74) / 0.14);
			const spin = mid ? 2 * Math.PI * smooth(a / 0.695) : 0.4 * recoil * (i - 1);
			m.position.y =
				(mid ? 25 : 13) + Math.sin(t * 1.95 + i * 2) * 0.77 + (mid ? 8.6 : 1.65) * recoil;
			m.position.x = X + (i - 1) * (17 * heroSmall + recoil * 1.5);
			m.rotation.set(
				-0.12 + 0.13 * recoil,
				Math.sin(t * 1.42 + i) * 0.52 + spin,
				(i - 1) * -0.15 + 0.075 * recoil,
			);
			m.scale.setScalar((mid ? 1.2 : 0.76) * heroSmall);
		});
		const q = clamp((age - contact) / 0.58);
		bits.forEach((m, i) => {
			m.visible = q > 0 && q < 1;
			const a = i * 2.4,
				spread = (4 + (1 - (1 - q) ** 2) * (7 + (i % 4))) * heroSmall;
			m.position.set(
				X + Math.cos(a) * spread,
				22 + Math.sin(a) * spread * 0.65 + 12 * q - 16 * q * q,
				3 + Math.cos(i) * q * 5,
			);
			m.rotation.set(q * 4, a, q * 6);
			m.scale.setScalar(wave(q) * 0.83 * heroSmall);
		});
		for (const animate of objects) {
			animate(t, dt);
		}
		pointer.press = false;
		if (renderer) {
			renderer.render(scene, cam);
		} else {
			fallback();
		}
		raf = 0;
		if (!calm) {
			wake();
		}
	}
	function redraw() {
		if (!canvas.clientWidth || !canvas.clientHeight) {
			return;
		}
		cancelAnimationFrame(raf);
		raf = 0;
		release();
		build();
		followScroll();
		frame(performance.now());
		hero.setAttribute("data-ready", "");
	}

	const sizeObserver = new ResizeObserver(redraw);
	sizeObserver.observe(canvas);
	const themeObserver = new MutationObserver(redraw);
	themeObserver.observe(document.documentElement, { attributeFilter: ["class"] });
	return () => {
		onScreen = false;
		input.abort();
		cancelAnimationFrame(raf);
		sizeObserver.disconnect();
		themeObserver.disconnect();
		observer.disconnect();
		hit.removeEventListener("click", jump);
		document.removeEventListener("visibilitychange", wake);
		reduce.removeEventListener("change", motionChanged);
		for (const m of models) {
			m.dispose();
		}
		geo.dispose();
		mat.dispose();
		flat.dispose();
		sun.shadow.dispose();
		renderer?.dispose();
	};
}
