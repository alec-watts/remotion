let serial = 0;
const trace = (...data: unknown[]) =>
	console.log('WORKER_TRACE', Math.round(performance.now()), ...data);
const NativeWorker = globalThis.Worker;
globalThis.Worker = class extends NativeWorker {
	private id = ++serial;
	constructor(url: URL | string, opts?: WorkerOptions) {
		super(url, opts);
		trace(this.id, 'started');
		this.addEventListener(
			'message',
			(e) => trace(this.id, 'received', e.data?.id ?? typeof e.data),
			{once: true},
		);
		this.addEventListener('error', (e) => trace(this.id, 'error', e.message));
	}
	postMessage(...args: [any, (Transferable[] | StructuredSerializeOptions)?]) {
		trace(this.id, 'sent', args[0]?.command?.type ?? args[0]?.type);
		if (Array.isArray(args[1])) super.postMessage(args[0], args[1]);
		else super.postMessage(args[0], args[1]);
	}
	terminate() {
		trace(this.id, 'terminated');
		super.terminate();
	}
} as typeof Worker;
export {};
