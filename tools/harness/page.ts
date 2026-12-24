// The tests work in a worker, as players do, so a visualizer that needs a page fails here too.
new Worker('/worker.js', { type: 'module' })
