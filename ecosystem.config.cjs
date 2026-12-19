module.exports = {
  apps: [{
    name: 'gouty-dev',
    script: 'src/runtime.js',
    cwd: __dirname,
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    watch: false,
    max_memory_restart: '400M',
    time: true,
    env: { NODE_ENV: 'production' }
  }]
};
