#!/usr/bin/env python3
"""
Upsprint.io Load Testing Script
Tests the application's ability to handle concurrent users
"""

import asyncio
import aiohttp
import time
import statistics
from dataclasses import dataclass
from typing import List
import json

# Configuration
BASE_URL = "https://upsprint.io"  # Change to preview URL for testing
CONCURRENT_USERS = [10, 25, 50, 100]  # Test different load levels
REQUESTS_PER_USER = 5

@dataclass
class RequestResult:
    endpoint: str
    status_code: int
    response_time: float
    success: bool
    error: str = None

class LoadTester:
    def __init__(self, base_url: str):
        self.base_url = base_url
        self.results: List[RequestResult] = []
        
    async def make_request(self, session: aiohttp.ClientSession, endpoint: str, method: str = "GET", data: dict = None) -> RequestResult:
        """Make a single HTTP request and record results"""
        url = f"{self.base_url}{endpoint}"
        start_time = time.time()
        
        try:
            if method == "GET":
                async with session.get(url, timeout=aiohttp.ClientTimeout(total=30)) as response:
                    await response.text()
                    response_time = time.time() - start_time
                    return RequestResult(
                        endpoint=endpoint,
                        status_code=response.status,
                        response_time=response_time,
                        success=response.status < 400
                    )
            elif method == "POST":
                async with session.post(url, json=data, timeout=aiohttp.ClientTimeout(total=30)) as response:
                    await response.text()
                    response_time = time.time() - start_time
                    return RequestResult(
                        endpoint=endpoint,
                        status_code=response.status,
                        response_time=response_time,
                        success=response.status < 400
                    )
        except asyncio.TimeoutError:
            return RequestResult(
                endpoint=endpoint,
                status_code=0,
                response_time=30.0,
                success=False,
                error="Timeout"
            )
        except Exception as e:
            return RequestResult(
                endpoint=endpoint,
                status_code=0,
                response_time=time.time() - start_time,
                success=False,
                error=str(e)
            )
    
    async def simulate_user(self, session: aiohttp.ClientSession, user_id: int):
        """Simulate a single user's journey through the app"""
        endpoints = [
            ("/api/health", "GET", None),
            ("/", "GET", None),  # Landing page
            ("/api/circles/discover", "GET", None),
            ("/preview", "GET", None),
            ("/research", "GET", None),
        ]
        
        user_results = []
        for endpoint, method, data in endpoints:
            result = await self.make_request(session, endpoint, method, data)
            user_results.append(result)
            # Small delay between requests (realistic user behavior)
            await asyncio.sleep(0.1)
        
        return user_results
    
    async def run_load_test(self, num_users: int):
        """Run load test with specified number of concurrent users"""
        print(f"\n{'='*60}")
        print(f"Testing with {num_users} concurrent users...")
        print(f"{'='*60}")
        
        connector = aiohttp.TCPConnector(limit=num_users * 2)
        async with aiohttp.ClientSession(connector=connector) as session:
            start_time = time.time()
            
            # Create tasks for all simulated users
            tasks = [self.simulate_user(session, i) for i in range(num_users)]
            
            # Run all users concurrently
            all_results = await asyncio.gather(*tasks)
            
            total_time = time.time() - start_time
            
            # Flatten results
            flat_results = [r for user_results in all_results for r in user_results]
            
            return self.analyze_results(flat_results, num_users, total_time)
    
    def analyze_results(self, results: List[RequestResult], num_users: int, total_time: float) -> dict:
        """Analyze and report test results"""
        successful = [r for r in results if r.success]
        failed = [r for r in results if not r.success]
        
        response_times = [r.response_time for r in successful]
        
        stats = {
            "concurrent_users": num_users,
            "total_requests": len(results),
            "successful_requests": len(successful),
            "failed_requests": len(failed),
            "success_rate": f"{(len(successful) / len(results) * 100):.1f}%",
            "total_test_time": f"{total_time:.2f}s",
            "requests_per_second": f"{len(results) / total_time:.1f}",
        }
        
        if response_times:
            stats["avg_response_time"] = f"{statistics.mean(response_times):.3f}s"
            stats["min_response_time"] = f"{min(response_times):.3f}s"
            stats["max_response_time"] = f"{max(response_times):.3f}s"
            stats["p95_response_time"] = f"{sorted(response_times)[int(len(response_times) * 0.95)]:.3f}s"
        
        # Print results
        print(f"\n📊 Results for {num_users} concurrent users:")
        print(f"   Total Requests: {stats['total_requests']}")
        print(f"   ✅ Successful: {stats['successful_requests']}")
        print(f"   ❌ Failed: {stats['failed_requests']}")
        print(f"   Success Rate: {stats['success_rate']}")
        print(f"   Requests/Second: {stats['requests_per_second']}")
        
        if response_times:
            print(f"\n⏱️  Response Times:")
            print(f"   Average: {stats['avg_response_time']}")
            print(f"   Min: {stats['min_response_time']}")
            print(f"   Max: {stats['max_response_time']}")
            print(f"   P95: {stats['p95_response_time']}")
        
        if failed:
            print(f"\n⚠️  Failed Requests:")
            error_counts = {}
            for r in failed:
                key = f"{r.endpoint} - {r.error or f'Status {r.status_code}'}"
                error_counts[key] = error_counts.get(key, 0) + 1
            for error, count in sorted(error_counts.items(), key=lambda x: -x[1])[:5]:
                print(f"   {error}: {count}")
        
        return stats

async def main():
    print("🚀 Upsprint.io Load Testing")
    print("=" * 60)
    
    tester = LoadTester(BASE_URL)
    all_stats = []
    
    for num_users in CONCURRENT_USERS:
        stats = await tester.run_load_test(num_users)
        all_stats.append(stats)
        # Wait between test runs
        await asyncio.sleep(2)
    
    # Summary
    print("\n" + "=" * 60)
    print("📋 SUMMARY")
    print("=" * 60)
    print(f"\n{'Users':<10} {'Success':<10} {'RPS':<10} {'Avg Time':<12} {'P95 Time':<12}")
    print("-" * 54)
    for s in all_stats:
        print(f"{s['concurrent_users']:<10} {s['success_rate']:<10} {s['requests_per_second']:<10} {s.get('avg_response_time', 'N/A'):<12} {s.get('p95_response_time', 'N/A'):<12}")
    
    # Save results
    with open('/app/backend/tests/load_test_results.json', 'w') as f:
        json.dump(all_stats, f, indent=2)
    print(f"\n✅ Results saved to /app/backend/tests/load_test_results.json")

if __name__ == "__main__":
    asyncio.run(main())
