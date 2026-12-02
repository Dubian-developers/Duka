{
    "version": 2,
    "builds" : [
        {
            "src": "server.js",
            "use": "@vercel/node",
            "config": { "includefiles": ["sales.json"] }

        }
    ]
    "routes": [
        { "src": "/(.*)", "handler": "server.js" }
    ] 
}