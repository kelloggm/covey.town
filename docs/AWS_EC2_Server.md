## Building Covey Town to Run on AWS
To use AWS to run a server for Covey Town you must set up Covey Town on an AWS EC2 Machine
To setup AWS follow the documentation on the CS490 website under Depolyment Demo
  There is no longer Ubuntu 22.04, use the latest 26.04
  There is no t2.micro for free use t3
  Use t3.small not t3.micro, the extra ram is needed and free

# Setting up Covey Town
This section assumes you already connected to the EC2 machine referred to now as VM or the machine
You must clone the repo to the VM, this might require a Git PAT for your account to compelte this action
You must install the same dependancies:
  Nodejs 18.17.1
  Npm 9.7.1* (Might be slighly incorrect)
  Node Gysp
  GTK 2 if necessarry
  *There may be missing ones here but you get the gist

Afterwards you should be able to npm install and npm start in the correct directories and create localhosts

# Creating a Server
From here I was unable to create an open link anyone could join
Using Apache to creat HTTPS handshakes might be the best way but this is untested.