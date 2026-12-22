const { pipeline } = require('node:stream/promises');
const { stripVTControlCharacters } = require('node:util');

const colors = '(?:\\x1b\\[[0-9;]*m)*';
const servicePrefix = new RegExp(`^(${colors}\\[([a-z-]+)\\])`);
const prefixSeparator = new RegExp(`^${colors} `);
const taskPrefix = new RegExp(
	`^(${colors}\\[(Types|Runtime|Vite|Tests|Server|React|ServerTypes|ReactTypes)\\]${colors}) `,
);
const frontendProjectPrefix = new RegExp(`^(${colors}\\[(App|Worker|Node)\\]${colors}) `);
const taskWidth = '[Types] [Worker]'.length;

// Preserve ordinary foreground colors and resets, but escape other terminal controls.
const colorCode = '0|1|22|3[0-79]|9[0-7]';
const safeColors = new RegExp(`(\\x1b\\[(?:${colorCode})(?:;(?:${colorCode}))*m)`);

function sanitize(line) {
	return line
		.split(safeColors)
		.map((part, index) =>
			index % 2 === 1
				? part
				: stripVTControlCharacters(part).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, (character) =>
						character === '\r'
							? '\\r'
							: `\\x${character.charCodeAt(0).toString(16).padStart(2, '0')}`,
					),
		)
		.join('');
}

function formatLine(line, serviceNames, serviceWidth) {
	line = sanitize(line);
	const service = servicePrefix.exec(line);
	if (!service || !serviceNames.includes(service[2])) {
		return line;
	}

	// Consume only concurrently's padding and separator, preserving the message's indent.
	const padding = ' '.repeat(serviceWidth - service[2].length);
	const serviceEnd = service[0].length + padding.length;
	const separator = prefixSeparator.exec(line.slice(serviceEnd));
	if (line.slice(service[0].length, serviceEnd) !== padding || !separator) {
		return line;
	}

	const messageStart = serviceEnd + separator[0].length;
	let message = line.slice(messageStart);
	let label = '';
	const task = taskPrefix.exec(message);
	if (task) {
		label = task[1];
		message = message.slice(task[0].length);

		if (service[2] === 'wallet-frontend' && task[2] === 'Types') {
			const project = frontendProjectPrefix.exec(message);
			if (project) {
				label += ` ${project[1]}`;
				message = message.slice(project[0].length);
			}
		}
	}

	const taskPadding = ' '.repeat(taskWidth - stripVTControlCharacters(label).length);
	return `${line.slice(0, messageStart)}${label}${taskPadding} ${message}`;
}

async function* formatLogs(source, serviceNames) {
	const serviceWidth = Math.max(...serviceNames.map((name) => name.length));
	let pending = '';

	for await (const chunk of source) {
		const lines = (pending + chunk).split('\n');
		pending = lines.pop();
		for (const line of lines) {
			const hasCRLF = line.endsWith('\r');
			const content = hasCRLF ? line.slice(0, -1) : line;
			yield formatLine(content, serviceNames, serviceWidth) + (hasCRLF ? '\r\n' : '\n');
		}
	}

	if (pending) {
		yield formatLine(pending, serviceNames, serviceWidth);
	}
}

if (require.main === module) {
	const serviceNames = (process.argv[2] || '').split(',').filter(Boolean);

	// Keep draining the pipe while concurrently handles shutdown and closes stdout.
	for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
		process.on(signal, () => {});
	}

	pipeline(process.stdin.setEncoding('utf8'), (source) => formatLogs(source, serviceNames), process.stdout).catch(
		(error) => {
			if (error.code !== 'EPIPE') {
				console.error(error);
				process.exitCode = 1;
			}
		},
	);
}

module.exports = { formatLogs };
