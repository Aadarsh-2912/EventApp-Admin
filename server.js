const concurrently = require('concurrently');
const path = require('path');

console.log('Starting EventApp Backend Services...');

const { result } = concurrently([
    {
        command: 'npm run dev',
        name: 'VENDOR',
        cwd: path.resolve(__dirname, 'vendor-reg'),
        prefixColor: 'blue'
    },
    {
        command: 'npm run dev',
        name: 'PORTAL',
        cwd: path.resolve(__dirname, 'vendor-portal'),
        prefixColor: 'magenta'
    },
    {
        command: 'npm run dev',
        name: 'USER',
        cwd: path.resolve(__dirname, 'user-apis'),
        prefixColor: 'green'
    }
], {
    prefix: 'name',
    killOthers: ['failure', 'success'],
    restartTries: 3,
});

result.then(
    () => console.log('All processes finished successfully'),
    (error) => console.error('One or more processes failed:', error)
);
