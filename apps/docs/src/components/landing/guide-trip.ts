// Positions are viewport pixels measured at the baker's feet.
type Point = { x: number; y: number };
type Grab = Point & { id: number; last: number; moved: boolean };
const limit = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

export function createStarRefresh(
	locale: string,
	signal: AbortSignal,
	update: (count: string) => void,
) {
	let requested = false;
	return async () => {
		if (requested) {
			return;
		}
		requested = true;
		let stars: unknown;
		try {
			const response = await fetch("/api/github-stars", { signal });
			stars = response.ok ? await response.json() : null;
		} catch {
			// Keep the build-time count if the request fails or the scene unmounts.
			return;
		}
		if (typeof stars === "number" && Number.isSafeInteger(stars) && stars >= 0) {
			update(stars.toLocaleString(locale));
		}
	};
}

export function mountTrip(guide: HTMLElement, reduce: MediaQueryList, signal: AbortSignal) {
	const actor = guide.querySelector<HTMLButtonElement>(".travel-toast");
	const stage = guide.closest<HTMLElement>(".toast-stage");
	const invite = guide.querySelector<HTMLElement>(".star-invite");
	const distribution = document.querySelector<HTMLElement>("#distribution");
	const install = document.querySelector<HTMLElement>("#create");
	const tabs = install?.querySelector<HTMLElement>(".install-tabs");
	const header = document.querySelector<HTMLElement>("#nd-nav");
	if (!actor || !stage || !distribution || !install || !tabs || !header || !invite) {
		return () => {};
	}

	let greeted = false;
	let active = false,
		playing = false,
		dragged = false;
	let grab: Grab | undefined;
	let returning: (Point & { start: number; width: number }) | undefined;
	let raf = 0,
		previous = 0;
	let size = 0,
		floor = 0,
		ceiling = 0;
	let platform: DOMRect;
	let origin: Point;
	let resting: "dock" | "floor" | "command" | null = "dock";
	let x = 0,
		y = 0,
		vx = 0,
		vy = 0;
	let compression = 0,
		spring = 0;
	let boxImpact = false;

	// A timeout ends this idle period. Only a deliberate dismissal ends the invitation.
	let dismissed = false;
	let timer: number | undefined;
	const hide = () => {
		window.clearTimeout(timer);
		invite.hidden = true;
	};
	const dismiss = () => {
		dismissed = true;
		if (invite.contains(document.activeElement)) {
			actor.focus({ preventScroll: true });
		}
		hide();
	};
	const hideLater = () => {
		if (invite.hidden) {
			return;
		}
		window.clearTimeout(timer);
		timer = window.setTimeout(() => {
			if (!invite.matches(":hover,:focus-within")) {
				hide();
			}
		}, 6000);
	};
	const positionInvite = () => {
		const bottom = y - size * 0.87 - 15;
		const left = limit(x - invite.offsetWidth / 2, 10, innerWidth - invite.offsetWidth - 10);
		invite.style.left = left + "px";
		invite.style.top = bottom - invite.offsetHeight + "px";
		invite.style.setProperty("--tip", limit(x - left, 20, invite.offsetWidth - 20) + "px");
	};
	const refreshStars = createStarRefresh(document.documentElement.lang, signal, (value) => {
		const count = invite.querySelector("strong");
		if (count) {
			count.textContent = value;
			count.hidden = false;
			if (!invite.hidden) {
				positionInvite();
			}
		}
	});
	const idle = () => {
		// Scrolling moves the platform. Keep a focused invitation attached to the toast.
		if (playing && invite.contains(document.activeElement)) {
			positionInvite();
			return;
		}
		hide();
		if (dismissed || !playing || !resting || grab || document.hidden || compression || spring) {
			return;
		}
		timer = window.setTimeout(() => {
			invite.hidden = false;
			positionInvite();
			void refreshStars();
			hideLater();
		}, 2000);
	};
	invite.querySelector("a")?.addEventListener("click", dismiss, { signal });
	invite.querySelector("button")?.addEventListener("click", dismiss, { signal });
	invite.addEventListener("pointerleave", hideLater, { signal });
	invite.addEventListener("focusout", hideLater, { signal });
	document.addEventListener("visibilitychange", idle, { signal });
	document.addEventListener(
		"pointerdown",
		(event) => {
			if (playing && !event.composedPath().includes(invite)) {
				idle();
			}
		},
		{ signal, passive: true },
	);
	document.addEventListener(
		"keydown",
		(event) => {
			if (event.key === "Escape" && !invite.hidden) {
				dismiss();
			}
		},
		{ signal },
	);

	const draw = (tilt = limit(vx / 65, -20, 20), scale = 1) => {
		const squash = Math.max(0, compression) / 42;
		const dx = playing ? x - size / 2 : x - origin.x;
		const dy = playing ? y - (size * 55) / 64 : y - origin.y;
		actor.style.transform = `translate3d(${dx}px,${dy + compression}px,0) rotate(${tilt}deg) scale(${scale + squash},${scale - squash})`;
		tabs.style.setProperty("--impact", boxImpact ? `${compression}px` : "0px");
		const docked = !playing && resting === "dock" && !returning;
		stage.toggleAttribute("data-roaming", !docked);
		actor.toggleAttribute("data-returning", returning !== undefined);
		// Greet once per visit, not on every scroll back or change of order.
		if (!greeted && docked && origin.y >= ceiling && origin.y <= innerHeight) {
			greeted = true;
			if (!reduce.matches) {
				actor.querySelector(".toast-hand")?.setAttribute("data-hello", "");
			}
		}
		if (playing) {
			idle();
		}
	};

	const measure = () => {
		const rect = guide.getBoundingClientRect();
		origin = { x: rect.left + rect.width / 2, y: rect.top + (rect.height * 55) / 60 };
		size = playing ? limit(innerWidth * 0.078, 64, 94) : rect.width;
		ceiling = header.offsetHeight + (size * 55) / 64;
		// Keep the baker and its invitation above the footer.
		floor = Math.min(innerHeight, install.getBoundingClientRect().bottom) - 12;
		// The tab panel stays still while its button flexes on impact.
		platform = (
			tabs.querySelector('[role="tabpanel"][data-state="active"]') ?? tabs
		).getBoundingClientRect();
	};

	const overCommand = () =>
		platform.top < floor && platform.top > ceiling && x >= platform.left && x <= platform.right;
	const park = () => {
		if (resting === "dock") {
			x = origin.x;
			y = origin.y;
		} else if (resting === "command") {
			y = platform.top;
		} else if (resting === "floor") {
			y = floor;
		}
	};

	function wake() {
		if (!raf) {
			previous = performance.now();
			raf = requestAnimationFrame(frame);
		}
	}
	function impact(speed: number, box: boolean) {
		boxImpact = box;
		spring = Math.min(130, speed * 0.26);
	}

	const integrate = (dt: number) => {
		if (!resting && !grab) {
			const before = y;
			vy += 1850 * dt;
			y += vy * dt;
			x += vx * dt;
			vx *= Math.exp(-dt * 1.9);
			const bounded = limit(x, size / 2, innerWidth - size / 2);
			if (bounded !== x) {
				x = bounded;
				vx *= -0.62;
			}
			if (y < ceiling) {
				y = ceiling;
				vy = Math.abs(vy) * 0.43;
			}
			const onBox = overCommand() && before <= platform.top + 1;
			const bottom = onBox ? platform.top : floor;
			if (
				!playing &&
				vy > 0 &&
				before <= origin.y &&
				y >= origin.y &&
				Math.abs(x - origin.x) < size / 2
			) {
				resting = "dock";
				vx = vy = 0;
				park();
			} else if (y >= bottom && vy > 0) {
				y = bottom;
				impact(vy, onBox);
				vx *= 0.66;
				vy *= -0.42;
				if (-vy < 74) {
					resting = !playing ? "dock" : onBox ? "command" : "floor";
					vx = vy = 0;
					park();
				}
			}
		}
		spring += (-340 * compression - 21 * spring) * dt;
		compression += spring * dt;
		if (Math.abs(compression) < 0.03 && Math.abs(spring) < 0.6) {
			compression = spring = 0;
		}
	};
	const frame = (now: number) => {
		raf = 0;
		if (returning) {
			// Spring from the last viewport position to the moving workbench, with one flip.
			const t = limit((now - returning.start) / 560, 0, 1);
			if (t < 1) {
				const arc = 4 * t * (1 - t);
				const ease = t * t * (3 - 2 * t);
				const dx = origin.x - returning.x;
				const direction = dx < 0 ? -1 : 1;
				// Narrow the arc for nearly vertical drops beside the viewport edge.
				x = returning.x + dx * ease + arc * limit(dx / 4, -40, 40);
				const lift = Math.min(150, Math.max(0, origin.y - ceiling) + 50);
				y = returning.y + (origin.y - returning.y) * t - arc * lift;
				draw(direction * ease * 360, 1 + (returning.width / size - 1) * (1 - ease));
				raf = requestAnimationFrame(frame);
				return;
			}
			returning = undefined;
			park();
			impact(320, false);
			previous = now;
		}
		// Keep collisions accurate on slower frames, without simulating time spent in a background tab.
		const delta = limit((now - previous) / 1000, 0, 0.15);
		previous = now;
		const steps = Math.max(1, Math.ceil(delta * 90));
		for (let i = 0; i < steps; i++) {
			integrate(delta / steps);
		}
		draw();
		if ((!resting && !grab) || compression || spring) {
			raf = requestAnimationFrame(frame);
		}
	};

	const releaseGrab = () => {
		if (grab && actor.hasPointerCapture(grab.id)) {
			actor.releasePointerCapture(grab.id);
		}
		grab = undefined;
		actor.removeAttribute("data-grabbed");
	};

	const reset = () => {
		hide();
		releaseGrab();
		cancelAnimationFrame(raf);
		returning = undefined;
		raf = 0;
		vx = vy = spring = compression = 0;
		tabs.style.removeProperty("--impact");
		actor.style.removeProperty("transform");
		actor.style.removeProperty("width");
		actor.removeAttribute("data-free");
		actor.removeAttribute("data-returning");
		stage.removeAttribute("data-roaming");
		actor.querySelector("[data-hello]")?.removeAttribute("data-hello");
		resting = "dock";
	};

	const drop = () => {
		reset();
		actor.disabled = reduce.matches && !playing;
		measure();
		if (playing) {
			actor.setAttribute("data-free", "");
			actor.style.width = size + "px";
			// Aim for the open end of the command without landing on the tabs.
			const destination = platform.right - size / 2 - 8;
			x = limit(destination - 64, size / 2, innerWidth - size / 2);
			// Keep the falling baker below the FAQ links while both sections are visible.
			y = Math.max(ceiling, distribution.getBoundingClientRect().top + (size * 55) / 64);
			vx = 172;
			if (reduce.matches) {
				x = destination;
				vx = 0;
				resting = overCommand() ? "command" : "floor";
				park();
			} else {
				resting = null;
				wake();
			}
		} else {
			park();
		}
		draw();
	};

	const returnToDock = () => {
		const launch = { x, y, width: size, start: performance.now() };
		playing = false;
		drop();
		if (!reduce.matches) {
			returning = launch;
			frame(launch.start);
		}
	};

	const update = (enabled: boolean) => {
		const previousTop = platform?.top;
		if (enabled) {
			measure();
		}
		// Once the baker no longer fits above the command, the invitation would cover Copy.
		if (!enabled || platform.top <= ceiling || floor <= ceiling) {
			if (active) {
				reset();
			}
			active = playing = false;
			return;
		}
		// Return the baker before it can follow the reader back over the FAQ links.
		const enter = distribution.getBoundingClientRect().top < innerHeight * 0.57;
		if (playing && !enter) {
			returnToDock();
			return;
		}
		if (!active || (!playing && enter)) {
			active = true;
			playing = enter;
			drop();
			return;
		}
		if (returning) {
			return;
		}
		if (playing) {
			actor.style.width = size + "px";
			y = Math.min(y, floor);
			x = limit(x, size / 2, innerWidth - size / 2);
			if (resting === "command" && !overCommand()) {
				resting = reduce.matches ? "floor" : null;
				wake();
			} else if (
				!grab &&
				resting !== "command" &&
				previousTop >= y &&
				platform.top < y &&
				overCommand()
			) {
				// Only catch the feet if the box crossed them from below.
				vx = vy = 0;
				resting = "command";
				if (!reduce.matches) {
					impact(210, true);
					wake();
				}
			}
		}
		park();
		draw();
	};

	const place = () => {
		resting = overCommand() && y <= platform.top ? "command" : "floor";
		vx = vy = 0;
		park();
		draw();
	};

	const hop = (speed = 0) => {
		if (!active || returning || reduce.matches || grab) {
			return;
		}
		hide();
		resting = null;
		vx = speed;
		vy = -420;
		wake();
	};
	actor.addEventListener(
		"pointerdown",
		(e) => {
			if (!active || returning || !e.isPrimary || e.button !== 0) {
				return;
			}
			hide();
			actor.setPointerCapture(e.pointerId);
			grab = {
				id: e.pointerId,
				x: e.clientX - x,
				y: e.clientY - y,
				last: e.timeStamp,
				moved: false,
			};
			actor.setAttribute("data-grabbed", "");
			dragged = false;
			vx = vy = spring = compression = 0;
		},
		{ signal },
	);
	actor.addEventListener(
		"pointermove",
		(e) => {
			if (!grab || e.pointerId !== grab.id) {
				return;
			}
			const px = limit(e.clientX - grab.x, size / 2, innerWidth - size / 2);
			const py = limit(e.clientY - grab.y, ceiling, floor);
			if (!grab.moved && Math.hypot(px - x, py - y) < 4) {
				return;
			}
			resting = null;
			grab.moved = true;
			const dt = Math.max(8, e.timeStamp - grab.last) / 1000;
			grab.last = e.timeStamp;
			vx = limit((px - x) / dt, -1250, 1250);
			vy = limit((py - y) / dt, -1100, 1100);
			x = px;
			y = py;
			draw();
		},
		{ signal },
	);
	actor.addEventListener(
		"pointerup",
		(e) => {
			if (!grab || e.pointerId !== grab.id) {
				return;
			}
			dragged = grab.moved;
			if (dragged && !playing) {
				returnToDock();
				return;
			}
			if (e.timeStamp - grab.last > 75) {
				vx = vy = 0;
			}
			releaseGrab();
			if (reduce.matches) {
				place();
			} else {
				wake();
			}
		},
		{ signal },
	);
	actor.addEventListener(
		"lostpointercapture",
		() => {
			if (grab) {
				drop();
			}
		},
		{ signal },
	);
	actor.addEventListener(
		"click",
		(e) => {
			if (!dragged || e.detail === 0) {
				hop();
			}
			dragged = false;
		},
		{ signal },
	);
	actor.addEventListener(
		"keydown",
		(e) => {
			if (e.key === "Escape" && grab) {
				drop();
			}
			if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
				if (!active || returning || grab) {
					return;
				}
				e.preventDefault();
				const direction = e.key === "ArrowRight" ? 1 : -1;
				if (reduce.matches) {
					x = limit(x + direction * size, size / 2, innerWidth - size / 2);
					place();
				} else {
					hop(direction * 400);
				}
			}
		},
		{ signal },
	);
	tabs.addEventListener(
		"click",
		(e) => {
			const box = tabs.querySelector(".install-command");
			if (resting === "command" && box && e.composedPath().includes(box)) {
				hop();
			}
		},
		{ signal },
	);
	const resize = new ResizeObserver(() => {
		if (active) {
			update(true);
		}
	});
	resize.observe(guide);
	resize.observe(tabs);
	resize.observe(distribution);
	reduce.addEventListener(
		"change",
		() => {
			if (active) {
				drop();
			}
		},
		{ signal },
	);
	signal.addEventListener(
		"abort",
		() => {
			reset();
			resize.disconnect();
		},
		{ once: true },
	);
	return update;
}
