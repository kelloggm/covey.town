// This function is used to provide error messages to the user that are
// different than the error messages provided by the SDK.
export default function enhanceMessage(message = '', code?: string) {
  switch (code) {
    case 'INVALID_PARAMS': // Usually a wrong App ID, or a token that doesn't match the channel/uid
    case 'CAN_NOT_GET_GATEWAY_SERVER': // Agora rejected the token or App ID
      return (
        message + '. Please make sure the Agora App ID and certificate are configured correctly.'
      );
    default:
      return message;
  }
}
