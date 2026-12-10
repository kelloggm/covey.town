## Cloudflare Tunneling
Tunneling refers to a wrapper than turns HTTP connections into HTTPS connections. It handles networking handshakes for secruity reasons, without it, webpages will not open for security reasons.

To build Covey Town you will need to:
  1. Create 2 Cloudflare tunnels
    One for the backend
    One for the frontend
  2. Modify the .env file in /frontend
  3. Repeat these steps EVERY time you build Covey Town

# Creating Tunnels
To create tunnels you will need to use the commands: 
  cloudflared tunnel --url localhost:3000
  cloudflared tunnel --url localhost:8081

As you may be familiar with, these are the ports for frontend (3000) and backend (8081)
Execute these commands in Powershell, this can be accessed through a VS Code terminal or your own CMD on your device
After executing these commands you will get a long text output describing how to use Cloudflare and what to expect.
'THE MOST IMPORTANT THING' Is to find the blurb at the beginning:
   +--------------------------------------------------------------------------------------------+
   |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |
   |  https://notre-gardens-rebate-accidents.trycloudflare.com                                  |
   +--------------------------------------------------------------------------------------------+
The link it gives you is randomly generated EACH TIME you run this command.

# Modifying frontend/.env
The .env file of the frontend will have something like: NEXT_PUBLIC_TOWNS_SERVICE_URL = https://localhost:8081
This is the frontend passing a url to other parts of the code so that the backend can connect.
'COPY THE CLOUDFLARE LINK FOR THE 8081 COMMAND' and copy change the line to look like:
  NEXT_PUBLIC_TOWNS_SERVICE_URL = https://analysis-thereafter-installing-wright.trycloudflare.com

Sav your changes to the file.

# Running Covey Town
Afterwards, run the localhosts on your device using npm start in the frontend and townService directories
'COPY THE CLOUDFLARE LINK FOR THE 3000 COMMAND' This will be the link to access Covey Town
After using the link you should have an error free running version of Covey Town

# Bugs
If you encounter an API Generic Error your .env file may not have been saved, restart the page, save your file, or restart the frontend server