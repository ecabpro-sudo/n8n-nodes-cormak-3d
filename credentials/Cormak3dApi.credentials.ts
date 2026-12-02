import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

import { API_BASE, CREDENTIAL } from '../nodes/Cormak3D/contract';

export class Cormak3dApi implements ICredentialType {
	name = CREDENTIAL;
	displayName = 'Cormak API';
	icon = {
		light: 'file:../nodes/Cormak3D/cormak.light.svg',
		dark: 'file:../nodes/Cormak3D/cormak.svg',
	} as const;
	documentationUrl = 'https://cormak.app/api/docs';
	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Create an API key in the API section of your Cormak account',
		},
	];
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { Authorization: '=Bearer {{ $credentials.apiKey.trim() }}' } },
	};
	test: ICredentialTestRequest = {
		request: {
			baseURL: API_BASE,
			url: '/account',
			method: 'GET',
			timeout: 20_000,
			disableFollowRedirect: true,
		},
	};
}
