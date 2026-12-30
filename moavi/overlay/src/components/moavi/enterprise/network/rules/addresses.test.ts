import { expect, it } from 'vitest'
import type { MicrosegSuggestion } from '@/lib/microseg/types'
import type { PolicyGuest } from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { addressMatches, listAddresses, matchingObservations, vmAddresses } from './addresses'

it('uses only hosts from the NIC and never silently drops an exclusion',()=>{
  expect(vmAddresses({ips:['192.0.2.4/24','192.0.2.4','fe80::1','::','2001:db8::1/64']} as PolicyGuest)).toEqual(['192.0.2.4/32','2001:db8::1/128'])
  expect(listAddresses({name:'a',members:[{cidr:'192.0.2.0/24'},{cidr:'192.0.2.4',nomatch:true}]})).toEqual([])
  expect(listAddresses({name:'a',members:[{cidr:'alias'}]})).toEqual([])
  expect(addressMatches('2001:db8::10','2001:db8::/64')).toBe(true)
  expect(addressMatches('2001:db8::10','2001:db9::/64')).toBe(false)
})

it('counts only observed address pairs with the selected direction and service',()=>{
  const rows = [{proto:'tcp',dport:'80',dst_zone_id:'a',pairs:[{src_ip:'192.0.2.1',hits:1},{src_ip:'192.0.2.2',hits:10}]}] as MicrosegSuggestion[]
  const rule = {src_zone_id:'',src_cidr:'192.0.2.1/32',dst_zone_id:'a',dst_cidr:'',proto:'tcp',dport:'79:81'}
  expect(matchingObservations(rows,[rule,rule]).map(r=>r.hits)).toEqual([1])
  expect(matchingObservations(rows,[{...rule,proto:'udp'},{...rule,dst_zone_id:'b'}])).toEqual([])
})
